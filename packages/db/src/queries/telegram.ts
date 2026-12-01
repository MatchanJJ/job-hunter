import { randomBytes } from 'node:crypto';
import type { AlertJob } from '@jh/core';
import { and, desc, eq, gte, inArray, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../client';
import {
  jobs,
  linkTokens,
  profiles,
  telegramLinks,
  userJobs,
  users,
} from '../schema';

type TgStatus = 'active' | 'blocked';
type JobStatus = typeof userJobs.$inferSelect.status;

const DAY = 86_400_000;

export async function createLinkToken(
  db: Db,
  userId: string,
  now: Date,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.insert(linkTokens).values({
    token,
    userId,
    expiresAt: new Date(now.getTime() + 30 * 60_000),
  });
  return token;
}

export async function redeemLinkToken(
  db: Db,
  token: string,
  chat: { chatId: number; tgUserId: number; username?: string },
  now: Date,
): Promise<{ userId: string } | null> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(linkTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(linkTokens.token, token),
          sql`${linkTokens.usedAt} IS NULL`,
          sql`${linkTokens.expiresAt} > ${now}`,
        ),
      )
      .returning({ userId: linkTokens.userId });
    if (!claimed) return null;
    const { userId } = claimed;
    await tx
      .delete(telegramLinks)
      .where(
        and(
          ne(telegramLinks.userId, userId),
          or(
            eq(telegramLinks.chatId, chat.chatId),
            eq(telegramLinks.tgUserId, chat.tgUserId),
          ),
        ),
      );
    const link = {
      chatId: chat.chatId,
      tgUserId: chat.tgUserId,
      username: chat.username ?? null,
      status: 'active' as const,
      linkedAt: now,
    };
    await tx
      .insert(telegramLinks)
      .values({ userId, ...link })
      .onConflictDoUpdate({ target: telegramLinks.userId, set: link });
    await tx
      .update(users)
      .set({ onboardedAt: sql`COALESCE(${users.onboardedAt}, ${now})` })
      .where(eq(users.id, userId));
    return { userId };
  });
}

export async function getTelegramLink(
  db: Db,
  userId: string,
): Promise<{ username: string | null; status: TgStatus } | null> {
  const [r] = await db
    .select({ username: telegramLinks.username, status: telegramLinks.status })
    .from(telegramLinks)
    .where(eq(telegramLinks.userId, userId));
  return r ?? null;
}

/** The user's newest link token, so a poll tracks the link just started, not an older one. */
export async function latestLinkTokenState(
  db: Db,
  userId: string,
): Promise<{ usedAt: Date | null; expiresAt: Date } | null> {
  const [r] = await db
    .select({ usedAt: linkTokens.usedAt, expiresAt: linkTokens.expiresAt })
    .from(linkTokens)
    .where(eq(linkTokens.userId, userId))
    .orderBy(desc(linkTokens.createdAt))
    .limit(1);
  return r ?? null;
}

export async function findUserByTgUser(
  db: Db,
  tgUserId: number,
): Promise<{ userId: string; chatId: number; status: TgStatus } | null> {
  const [r] = await db
    .select({
      userId: telegramLinks.userId,
      chatId: telegramLinks.chatId,
      status: telegramLinks.status,
    })
    .from(telegramLinks)
    .where(eq(telegramLinks.tgUserId, tgUserId));
  return r ?? null;
}

/** Button press: moves the row to `status` from any state; false when the user has no such row. */
export async function decideJob(
  db: Db,
  userId: string,
  jobId: string,
  status: 'applied' | 'saved' | 'skipped',
  now: Date,
): Promise<boolean> {
  const r = await db
    .update(userJobs)
    .set({ status, decidedAt: now, syncedAt: null })
    .where(and(eq(userJobs.userId, userId), eq(userJobs.jobId, jobId)))
    .returning({ jobId: userJobs.jobId });
  return r.length > 0;
}

export async function setAlertsPaused(
  db: Db,
  userId: string,
  paused: boolean,
): Promise<void> {
  await db
    .update(profiles)
    .set({ alertsPaused: paused })
    .where(eq(profiles.userId, userId));
}

export async function topJobs(
  db: Db,
  userId: string,
  days: number,
  n: number,
  now: Date,
): Promise<AlertJob[]> {
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      url: jobs.url,
      score: userJobs.score,
      fit: userJobs.fit,
      employmentType: jobs.employmentType,
      salary: jobs.salary,
      hoursPerWeek: jobs.hoursPerWeek,
      reasons: userJobs.reasons,
      redFlags: userJobs.redFlags,
    })
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .where(
      and(
        eq(userJobs.userId, userId),
        inArray(userJobs.status, ['scored', 'alerted', 'saved']),
        gte(userJobs.scoredAt, new Date(now.getTime() - days * DAY)),
      ),
    )
    .orderBy(desc(userJobs.score), desc(userJobs.scoredAt))
    .limit(n);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    score: r.score ?? 0,
    fit: r.fit ?? 'weak',
    employmentType: r.employmentType ?? undefined,
    salary: r.salary ?? undefined,
    hoursPerWeek: r.hoursPerWeek ?? undefined,
    reasons: r.reasons ?? '',
    redFlags: r.redFlags ?? '',
  }));
}

export async function stats(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ last7: Record<JobStatus, number>; appliedAllTime: number }> {
  const last7: Record<JobStatus, number> = {
    pending: 0,
    scored: 0,
    alerted: 0,
    applied: 0,
    saved: 0,
    skipped: 0,
    expired: 0,
    score_failed: 0,
  };
  const since = new Date(now.getTime() - 7 * DAY);
  const rows = await db
    .select({
      status: userJobs.status,
      n: sql<number>`count(*) FILTER (WHERE ${userJobs.createdAt} >= ${since})::int`,
      all: sql<number>`count(*)::int`,
    })
    .from(userJobs)
    .where(eq(userJobs.userId, userId))
    .groupBy(userJobs.status);
  let appliedAllTime = 0;
  for (const r of rows) {
    last7[r.status] = r.n;
    if (r.status === 'applied') appliedAllTime = r.all;
  }
  return { last7, appliedAllTime };
}

export async function markActive(db: Db, userId: string): Promise<void> {
  await db
    .update(telegramLinks)
    .set({ status: 'active' })
    .where(eq(telegramLinks.userId, userId));
}

export async function markBlocked(db: Db, userId: string): Promise<void> {
  await db
    .update(telegramLinks)
    .set({ status: 'blocked' })
    .where(eq(telegramLinks.userId, userId));
}
