import { sql } from 'drizzle-orm';
import type { Db } from '../client';
import { notices } from '../schema';

type NoticeKind = (typeof notices.$inferInsert)['kind'];

/** Inserts or updates the notice row only if it was last sent before `dayStart`; true if claimed. */
export async function claimNotice(
  db: Db,
  userId: string,
  kind: NoticeKind,
  now: Date,
  dayStart: Date,
): Promise<boolean> {
  const rows = await db
    .insert(notices)
    .values({ userId, kind, lastSentAt: now })
    .onConflictDoUpdate({
      target: [notices.userId, notices.kind],
      set: { lastSentAt: now },
      setWhere: sql`${notices.lastSentAt} < ${dayStart.toISOString()}::timestamptz`,
    })
    .returning({ userId: notices.userId });
  return rows.length > 0;
}
