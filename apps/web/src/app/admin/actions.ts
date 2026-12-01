'use server';

import { revalidatePath } from 'next/cache';
import { createInviteFor } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { requireAdmin } from '@/lib/session';

export async function createInviteCode(
  expiresInDays: number | null,
): Promise<string> {
  const { uid } = await requireAdmin();
  const code = await createInviteFor(getDb(), uid, expiresInDays);
  revalidatePath('/admin');
  return code;
}
