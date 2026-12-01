import { encryptSecret } from '@jh/core';
import {
  createInvitedUser,
  findUserBySub,
  resetSheetSync,
  saveGoogleToken,
  setGoogleSub,
  type Db,
  type GoogleToken,
  type Role,
} from '@jh/db';

export type CallbackDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  now: () => Date;
};

export type CallbackInput = {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  refreshToken?: string;
  scopes: string;
  inviteCode?: string;
  /** Set by Settings → Reconnect Google (R74). */
  reconnect?: boolean;
};

export type CallbackResult =
  | {
      kind: 'ok';
      userId: string;
      role: Role;
      next: '/onboarding' | '/settings';
    }
  | {
      kind: 'error';
      reason:
        | 'invite'
        | 'invite_required'
        | 'no_refresh'
        | 'retry_consent'
        | 'disabled';
    };

const RETRY = { kind: 'error', reason: 'retry_consent' } as const;
const INVITE = { kind: 'error', reason: 'invite' } as const;

export async function handleGoogleCallback(
  deps: CallbackDeps,
  input: CallbackInput,
): Promise<CallbackResult> {
  const { db, keyring } = deps;
  const email = input.email.trim().toLowerCase();
  let token: GoogleToken | undefined;
  if (input.refreshToken) {
    const enc = encryptSecret(input.refreshToken, keyring);
    token = {
      refreshTokenEnc: enc.ciphertext,
      keyVersion: enc.keyVersion,
      scopes: input.scopes,
    };
  }

  let user = await findUserBySub(db, input.sub);
  // R56: a seed-script user becomes the real account once Google vouches for the email.
  const seed =
    !user && input.emailVerified
      ? await findUserBySub(db, `seed:${email}`)
      : null;
  user ??= seed;

  if (user) {
    if (user.disabled) return { kind: 'error', reason: 'disabled' };
    if (!token && !user.hasGoogleToken) return RETRY;
    if (seed) await setGoogleSub(db, seed.id, input.sub);
    if (token) await saveGoogleToken(db, user.id, token);
    const reconnected = !!token && input.reconnect === true;
    if (reconnected) await resetSheetSync(db, user.id);
    return {
      kind: 'ok',
      userId: user.id,
      role: user.role,
      next: user.onboarded || reconnected ? '/settings' : '/onboarding',
    };
  }

  if (!input.inviteCode) return { kind: 'error', reason: 'invite_required' };
  // R57: checked before redeeming so a retry doesn't burn the invite.
  if (!token) return RETRY;
  const userId = await createInvitedUser(
    db,
    { googleSub: input.sub, email, name: input.name },
    input.inviteCode,
    token,
    deps.now(),
  );
  if (!userId) return INVITE;
  return { kind: 'ok', userId, role: 'user', next: '/onboarding' };
}

/** Where the callback route sends the browser; `retried` = the consent retry already happened. */
export function callbackRedirect(
  r: CallbackResult,
  retried: boolean,
  reconnect = false,
): string {
  if (r.kind === 'ok') return r.next;
  if (r.reason === 'retry_consent' && !retried)
    return `/api/auth/google/start?consent=1${reconnect ? '&reconnect=1' : ''}`;
  return `/?error=${r.reason === 'retry_consent' ? 'no_refresh' : r.reason}`;
}
