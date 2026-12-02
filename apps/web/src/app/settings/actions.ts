'use server';

import { setAlertsPaused } from '@jh/db';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { getDb, getKeyring } from '@/lib/db';
import { SESSION_COOKIE, requireUser } from '@/lib/session';
import { deleteAccountFor, removeLlmKeyFor } from '@/lib/settings';

export async function removeLlmKey(priority: unknown) {
  const { uid } = await requireUser();
  const r = await removeLlmKeyFor(getDb(), uid, priority);
  revalidatePath('/settings');
  return r;
}

export async function setPaused(paused: unknown): Promise<void> {
  const { uid } = await requireUser();
  await setAlertsPaused(getDb(), uid, z.boolean().parse(paused));
  revalidatePath('/settings');
}

export async function deleteAccount(
  confirm: unknown,
): Promise<{ ok: true } | { ok: false; error: 'confirm' }> {
  const { uid } = await requireUser();
  const r = await deleteAccountFor(
    { db: getDb(), keyring: getKeyring(), fetchFn: fetch },
    uid,
    confirm,
  );
  if (!r.ok) return r;
  (await cookies()).delete(SESSION_COOKIE);
  // No redirect(): it rejects the client's promise, which flashed the error text first.
  return { ok: true };
}
