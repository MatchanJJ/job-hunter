'use server';

import { createSheetsClient, refreshAccessToken } from '@jh/core';
import { getDb, getKeyring } from '@/lib/db';
import { env } from '@/lib/env';
import { createUserSheetFor, type CreateSheetResult } from '@/lib/sheet';
import { requireUser } from '@/lib/session';

export async function createUserSheet(): Promise<CreateSheetResult> {
  const { uid } = await requireUser();
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = env();
  return createUserSheetFor(
    {
      db: getDb(),
      keyring: getKeyring(),
      sheetsFor: createSheetsClient,
      refresh: (rt) =>
        refreshAccessToken(rt, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET),
    },
    uid,
  );
}
