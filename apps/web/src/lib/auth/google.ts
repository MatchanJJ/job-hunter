import { Google } from 'arctic';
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

export function googleClient(): Google {
  const e = env();
  return new Google(
    e.GOOGLE_CLIENT_ID,
    e.GOOGLE_CLIENT_SECRET,
    `${e.APP_URL}/api/auth/google/callback`,
  );
}
