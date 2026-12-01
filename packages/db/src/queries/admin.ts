import { desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { adminUserStatus, inviteCodes, runs, users } from '../schema';

/** Status-only: reads the admin view, invite codes (+ users.name) and runs; nothing else. */
export async function adminOverview(db: Db) {
  const [userRows, invites, runRows] = await Promise.all([
    db.select().from(adminUserStatus).orderBy(adminUserStatus.createdAt),
    db
      .select({
        code: inviteCodes.code,
        createdAt: inviteCodes.createdAt,
        usedByName: users.name,
        usedAt: inviteCodes.usedAt,
        expiresAt: inviteCodes.expiresAt,
      })
      .from(inviteCodes)
      .leftJoin(users, eq(users.id, inviteCodes.usedBy))
      .orderBy(desc(inviteCodes.createdAt)),
    db
      .select({
        stage: runs.stage,
        lastOk: sql`max(${runs.startedAt}) filter (where ${runs.ok})`.mapWith(
          runs.startedAt,
        ),
        lastFail:
          sql`max(${runs.startedAt}) filter (where ${runs.ok} = false)`.mapWith(
            runs.startedAt,
          ),
        stats: sql<unknown>`(array_agg(${runs.stats} order by ${runs.startedAt} desc, ${runs.id} desc))[1]`,
      })
      .from(runs)
      .groupBy(runs.stage)
      .orderBy(runs.stage),
  ]);
  return {
    users: userRows,
    invites: invites as ((typeof invites)[number] & {
      usedByName: string | null;
    })[],
    runs: runRows as {
      stage: string;
      lastOk: Date | null;
      lastFail: Date | null;
      stats: Record<string, unknown>;
    }[],
  };
}
