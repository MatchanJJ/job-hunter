'use server';

import { getDb } from '@/lib/db';
import { saveProfileFor, type SaveProfileResult } from '@/lib/profile';
import { requireUser } from '@/lib/session';

export async function saveProfile(input: unknown): Promise<SaveProfileResult> {
  const { uid } = await requireUser();
  return saveProfileFor({ db: getDb() }, uid, input);
}
