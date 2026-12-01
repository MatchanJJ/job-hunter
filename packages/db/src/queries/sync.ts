import { and, asc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { googleConnections, jobs, userJobs, users } from '../schema';

/** Active users whose Google connection is ok and has a sheet (TRD §7.6). */
export async function listSheetSyncUsers(db: Db) {
  const rows = await db
    .select({
      userId: users.id,
      refreshTokenEnc: googleConnections.refreshTokenEnc,
      keyVersion: googleConnections.keyVersion,
      sheetId: googleConnections.sheetId,
    })
    .from(googleConnections)
    .innerJoin(users, eq(users.id, googleConnections.userId))
    .where(
      and(
        eq(users.status, 'active'),
        eq(googleConnections.status, 'ok'),
        isNotNull(googleConnections.sheetId),
      ),
    );
  return rows.map((r) => ({ ...r, sheetId: r.sheetId! }));
}

/** Scored-or-later rows not yet in the sheet. `version` is updated_at at full precision. */
export async function listUnsyncedRows(db: Db, userId: string, limit = 500) {
  return db
    .select({
      jobId: userJobs.jobId,
      sheetRow: userJobs.sheetRow,
      version: sql<string>`${userJobs.updatedAt}::text`,
      uj: {
        score: userJobs.score,
        fit: userJobs.fit,
        status: userJobs.status,
        reasons: userJobs.reasons,
        redFlags: userJobs.redFlags,
        updatedAt: userJobs.updatedAt,
      },
      job: {
        id: jobs.id,
        url: jobs.url,
        title: jobs.title,
        salary: jobs.salary,
        employmentType: jobs.employmentType,
        hoursPerWeek: jobs.hoursPerWeek,
        foundAt: jobs.foundAt,
      },
    })
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .where(
      and(
        eq(userJobs.userId, userId),
        isNull(userJobs.syncedAt),
        ne(userJobs.status, 'pending'),
      ),
    )
    .orderBy(asc(userJobs.createdAt), asc(userJobs.jobId))
    .limit(limit);
}

/** True when any of the user's rows already has a place in the sheet. */
export async function hasSheetRows(db: Db, userId: string): Promise<boolean> {
  const r = await db
    .select({ one: sql`1` })
    .from(userJobs)
    .where(and(eq(userJobs.userId, userId), isNotNull(userJobs.sheetRow)))
    .limit(1);
  return r.length > 0;
}

/**
 * Marks rows synced only if unchanged since read, so a button press during the
 * sync leaves the row for the next tick. An appended row's sheet_row is stored
 * either way: the line exists now, so the next tick updates it instead of
 * appending a duplicate. Returns how many were marked synced.
 */
export async function markSynced(
  db: Db,
  userId: string,
  rows: { jobId: string; version: string; sheetRow?: number }[],
): Promise<number> {
  let n = 0;
  // shortcut: one UPDATE per row (≤ 500 per user per tick); batch it if ticks get slow.
  for (const r of rows) {
    const [done] = await db
      .update(userJobs)
      .set({
        syncedAt: sql`CASE WHEN ${userJobs.updatedAt} = ${r.version}::timestamptz THEN now() ELSE ${userJobs.syncedAt} END`,
        ...(r.sheetRow !== undefined && { sheetRow: r.sheetRow }),
      })
      .where(and(eq(userJobs.userId, userId), eq(userJobs.jobId, r.jobId)))
      .returning({ synced: sql<boolean>`${userJobs.syncedAt} IS NOT NULL` });
    if (done?.synced) n++;
  }
  return n;
}

/** The user's sheet is gone: forget it and ask them to reconnect. */
export async function clearGoogleSheet(db: Db, userId: string): Promise<void> {
  await db
    .update(googleConnections)
    .set({ sheetId: null, sheetUrl: null, status: 'expired' })
    .where(eq(googleConnections.userId, userId));
}
