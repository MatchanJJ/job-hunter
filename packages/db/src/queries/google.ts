import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { googleConnections, userJobs, users } from '../schema';

export type GoogleConnection = {
  name: string;
  refreshTokenEnc: string;
  keyVersion: number;
  sheetId: string | null;
  sheetUrl: string | null;
};

export async function getGoogleConnection(
  db: Db,
  userId: string,
): Promise<GoogleConnection | null> {
  const [r] = await db
    .select({
      name: users.name,
      refreshTokenEnc: googleConnections.refreshTokenEnc,
      keyVersion: googleConnections.keyVersion,
      sheetId: googleConnections.sheetId,
      sheetUrl: googleConnections.sheetUrl,
    })
    .from(googleConnections)
    .innerJoin(users, eq(users.id, googleConnections.userId))
    .where(eq(googleConnections.userId, userId));
  return r ?? null;
}

/** Stores a (new) sheet and queues a full resync of the user's rows (TRD §7.6). */
export async function saveGoogleSheet(
  db: Db,
  userId: string,
  sheet: { id: string; url: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(googleConnections)
      .set({
        sheetId: sheet.id,
        sheetUrl: sheet.url,
        status: 'ok',
        lastError: null,
      })
      .where(eq(googleConnections.userId, userId));
    await tx
      .update(userJobs)
      .set({ sheetRow: null, syncedAt: null })
      .where(eq(userJobs.userId, userId));
  });
}

export async function setGoogleStatus(
  db: Db,
  userId: string,
  status: 'ok' | 'expired',
): Promise<void> {
  await db
    .update(googleConnections)
    .set({ status, ...(status === 'ok' && { lastError: null }) })
    .where(eq(googleConnections.userId, userId));
}
