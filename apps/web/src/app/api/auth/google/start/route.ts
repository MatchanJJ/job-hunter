import { hasOkGoogleConnection } from '@jh/db';
import { generateCodeVerifier, generateState } from 'arctic';
import { NextResponse, type NextRequest } from 'next/server';
import { googleClient, OAUTH_COOKIE, SCOPES } from '@/lib/auth/google';
import { getDb } from '@/lib/db';
import { readSession } from '@/lib/session';

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const consent = params.get('consent') === '1';
  const invite = params.get('invite')?.trim().slice(0, 32);
  const state = generateState();
  const verifier = generateCodeVerifier();
  const url = googleClient().createAuthorizationURL(state, verifier, SCOPES);
  url.searchParams.set('access_type', 'offline');
  // TRD §6.2: consent unless we know this browser's user has a working token.
  const session = consent ? null : await readSession();
  const known =
    !!session && (await hasOkGoogleConnection(getDb(), session.uid));
  url.searchParams.set('prompt', known ? 'select_account' : 'consent');

  const res = NextResponse.redirect(url);
  res.cookies.set('oauth_state', state, OAUTH_COOKIE);
  res.cookies.set('oauth_verifier', verifier, OAUTH_COOKIE);
  if (invite) res.cookies.set('invite', invite, OAUTH_COOKIE);
  if (consent) res.cookies.set('oauth_retried', '1', OAUTH_COOKIE);
  else res.cookies.delete('oauth_retried');
  return res;
}
