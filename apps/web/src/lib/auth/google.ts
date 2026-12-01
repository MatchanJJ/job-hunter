import { createHash, randomBytes } from 'node:crypto';
import { env } from '../env';

export const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
];

// Short-lived cookies for the OAuth round trip.
export const OAUTH_COOKIE = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: 600,
} as const;

export type GoogleConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export function googleConfig(): GoogleConfig {
  const e = env();
  return {
    clientId: e.GOOGLE_CLIENT_ID,
    clientSecret: e.GOOGLE_CLIENT_SECRET,
    redirectUri: `${e.APP_URL}/api/auth/google/callback`,
  };
}

/** Round-trip marker cookies for this start: a value to set, or null to clear a stale one. */
export function startMarkers(params: URLSearchParams): {
  oauth_retried: string | null;
  oauth_reconnect: string | null;
} {
  return {
    oauth_retried: params.get('consent') === '1' ? '1' : null,
    oauth_reconnect: params.get('reconnect') === '1' ? '1' : null,
  };
}

export const randomToken = () => randomBytes(32).toString('base64url');

export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomToken();
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function buildAuthUrl(
  cfg: Pick<GoogleConfig, 'clientId' | 'redirectUri'>,
  state: string,
  challenge: string,
  prompt: 'consent' | 'select_account',
): URL {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt,
  }).toString();
  return u;
}

/** Exchanges the auth code; throws on a non-2xx reply (body not included: it may echo secrets). */
export async function exchangeCode(
  cfg: GoogleConfig,
  code: string,
  verifier: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ idToken: string; refreshToken?: string; scopes: string }> {
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: cfg.redirectUri,
    }).toString(),
  });
  if (!res.ok) throw new Error(`google token exchange failed: ${res.status}`);
  const j = (await res.json()) as {
    id_token?: unknown;
    refresh_token?: unknown;
    scope?: unknown;
  };
  if (typeof j.id_token !== 'string')
    throw new Error('google token exchange: no id_token');
  return {
    idToken: j.id_token,
    refreshToken:
      typeof j.refresh_token === 'string' ? j.refresh_token : undefined,
    scopes: typeof j.scope === 'string' ? j.scope : '',
  };
}
