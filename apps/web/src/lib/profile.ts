import { ProfileInput } from '@jh/core';
import { upsertProfile, type Db } from '@jh/db';
import { z } from 'zod';

export type SaveProfileResult =
  | { ok: true }
  | { ok: false; fieldErrors: Partial<Record<keyof ProfileInput, string[]>> };

export async function saveProfileFor(
  { db }: { db: Db },
  userId: string,
  raw: unknown,
): Promise<SaveProfileResult> {
  const parsed = ProfileInput.safeParse(raw);
  if (!parsed.success)
    return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  await upsertProfile(db, userId, parsed.data);
  return { ok: true };
}
