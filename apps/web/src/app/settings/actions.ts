'use server';

import { setAlertsPaused } from '@jh/db';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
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

export async function reconnectGoogle(): Promise<void> {
  await requireUser();
  redirect('/api/auth/google/start?consent=1&reconnect=1');
}

export async function deleteAccount(
  confirm: unknown,
): Promise<{ ok: false; error: 'confirm' }> {
  const { uid } = await requireUser();
  const r = await deleteAccountFor(
    { db: getDb(), keyring: getKeyring(), fetchFn: fetch },
    uid,
    confirm,
  );
  if (!r.ok) return r;
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/?deleted=1');
}
