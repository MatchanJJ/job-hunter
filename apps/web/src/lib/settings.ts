import { decryptSecret } from '@jh/core';
import {
  deleteUserAccount,
  getGoogleConnection,
  removeLlmKey,
  type Db,
} from '@jh/db';
import { z } from 'zod';

const Priority = z.union([z.literal(1), z.literal(2)]);

export async function removeLlmKeyFor(
  db: Db,
  userId: string,
  raw: unknown,
): Promise<{ ok: true } | { ok: false; error: 'only_key' | 'invalid' }> {
  const p = Priority.safeParse(raw);
  if (!p.success) return { ok: false, error: 'invalid' };
  return removeLlmKey(db, userId, p.data);
}

export type DeleteDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  fetchFn: typeof fetch;
};

/** Revoke Google (best effort), then delete the user and write the audit row. */
export async function deleteAccountFor(
  { db, keyring, fetchFn }: DeleteDeps,
  userId: string,
  confirm: unknown,
): Promise<{ ok: true } | { ok: false; error: 'confirm' }> {
  if (!z.literal('DELETE').safeParse(confirm).success)
    return { ok: false, error: 'confirm' };
  const conn = await getGoogleConnection(db, userId);
  if (conn) {
    try {
      const token = decryptSecret(
        conn.refreshTokenEnc,
        conn.keyVersion,
        keyring,
      );
      const res = await fetchFn('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
        signal: AbortSignal.timeout(5000), // a timeout lands in the catch below
      });
      if (!res.ok) console.error('google revoke failed', res.status);
    } catch (e) {
      // Name only: the message could echo the token.
      console.error('google revoke failed', (e as Error)?.name);
    }
  }
  await deleteUserAccount(db, userId);
  return { ok: true };
}
