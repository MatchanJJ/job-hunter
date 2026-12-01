import { decodeJwt } from 'jose';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { callbackRedirect, handleGoogleCallback } from '@/lib/auth/callback';
import { exchangeCode, googleConfig } from '@/lib/auth/google';
import { getDb, getKeyring } from '@/lib/db';
import { env } from '@/lib/env';
import { createSession } from '@/lib/session';

const Claims = z.object({
  sub: z.string().min(1),
  email: z.string().min(1),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const cookies = req.cookies;
  const go = (path: string) => {
    const res = NextResponse.redirect(`${env().APP_URL}${path}`);
    res.cookies.delete('oauth_state');
    res.cookies.delete('oauth_verifier');
    return res;
  };
  const done = (res: NextResponse) => {
    res.cookies.delete('invite');
    res.cookies.delete('oauth_retried');
    res.cookies.delete('oauth_reconnect');
    return res;
  };

  // Google sends error=access_denied when the user cancels consent.
  if (params.get('error')) return done(go('/?error=cancelled'));

  const code = params.get('code');
  const state = params.get('state');
  const verifier = cookies.get('oauth_verifier')?.value;
  if (
    !code ||
    !verifier ||
    !state ||
    state !== cookies.get('oauth_state')?.value
  )
    return new NextResponse('Invalid sign-in request. Please try again.', {
      status: 400,
    });

  let tokens: Awaited<ReturnType<typeof exchangeCode>>;
  try {
    tokens = await exchangeCode(googleConfig(), code, verifier);
  } catch {
    return new NextResponse('Google sign-in failed. Please try again.', {
      status: 400,
    });
  }
  // ID token comes straight from Google's token endpoint over TLS, so decoding is enough.
  const claims = Claims.parse(decodeJwt(tokens.idToken));

  const reconnect = cookies.has('oauth_reconnect');
  const result = await handleGoogleCallback(
    { db: getDb(), keyring: getKeyring(), now: () => new Date() },
    {
      sub: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified === true,
      name: claims.name ?? claims.email,
      refreshToken: tokens.refreshToken,
      scopes: tokens.scopes,
      inviteCode: cookies.get('invite')?.value,
      reconnect,
    },
  );
  const retried = cookies.has('oauth_retried');
  const res = go(callbackRedirect(result, retried, reconnect));
  if (result.kind === 'ok')
    await createSession(res, { uid: result.userId, role: result.role });
  // Keep invite + retry marker only across the one consent retry.
  if (result.kind === 'error' && result.reason === 'retry_consent' && !retried)
    return res;
  return done(res);
}
