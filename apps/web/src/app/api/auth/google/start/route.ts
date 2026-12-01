import { hasOkGoogleConnection } from '@jh/db';
import { NextResponse, type NextRequest } from 'next/server';
import {
  buildAuthUrl,
  createPkce,
  googleConfig,
  OAUTH_COOKIE,
  randomToken,
} from '@/lib/auth/google';
import { getDb } from '@/lib/db';
import { readSession } from '@/lib/session';

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const consent = params.get('consent') === '1';
  const invite = params.get('invite')?.trim().slice(0, 32);
  // TRD §6.2: consent unless we know this browser's user has a working token.
  const session = consent ? null : await readSession();
  const known =
    !!session && (await hasOkGoogleConnection(getDb(), session.uid));
  const state = randomToken();
  const { verifier, challenge } = createPkce();
  const url = buildAuthUrl(
    googleConfig(),
    state,
    challenge,
    known ? 'select_account' : 'consent',
  );

  const res = NextResponse.redirect(url);
  res.cookies.set('oauth_state', state, OAUTH_COOKIE);
  res.cookies.set('oauth_verifier', verifier, OAUTH_COOKIE);
  if (invite) res.cookies.set('invite', invite, OAUTH_COOKIE);
  if (params.get('reconnect') === '1')
    res.cookies.set('oauth_reconnect', '1', OAUTH_COOKIE);
  if (consent) res.cookies.set('oauth_retried', '1', OAUTH_COOKIE);
  else res.cookies.delete('oauth_retried');
  return res;
}
