import type { DigestJob, WeeklyStats } from '@jh/core';
import { and, asc, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { jobs, profiles, telegramLinks, userJobs, users } from '../schema';

const DAY = 86_400_000;
const STRONG = 75;

// Batch query across users (like pendingAlerts): the report jobs serve every user in one pass.
// R53: a paused user gets neither the digest nor the weekly report.
export async function digestUsers(
  db: Db,
): Promise<{ userId: string; chatId: number }[]> {
  const rows = await db
    .select({ userId: users.id, chatId: telegramLinks.chatId })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .innerJoin(telegramLinks, eq(telegramLinks.userId, users.id))
    .where(
      and(
        eq(users.status, 'active'),
        eq(telegramLinks.status, 'active'),
        eq(profiles.alertsPaused, false),
      ),
    )
    .orderBy(asc(users.id));
  return rows.map((r) => ({ userId: r.userId, chatId: Number(r.chatId) }));
}

// Batch query across users: same audience as the digest (R53).
export const weeklyUsers = digestUsers;

export async function digestJobs(
  db: Db,
  userId: string,
  dayStart: Date,
  dayEnd: Date,
): Promise<DigestJob[]> {
  return db
    .select({
      title: jobs.title,
      url: jobs.url,
      score: sql<number>`coalesce(${userJobs.score}, 0)`,
    })
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .where(
      and(
        eq(userJobs.userId, userId),
        gte(userJobs.scoredAt, dayStart),
        lt(userJobs.scoredAt, dayEnd),
      ),
    )
    .orderBy(desc(userJobs.score));
}

export async function weeklyStats(
  db: Db,
  userId: string,
  now: Date,
): Promise<WeeklyStats> {
  const since = new Date(now.getTime() - 7 * DAY);
  const [profile] = await db
    .select({ keywords: profiles.keywords })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  const rows = await db
    .select({
      status: userJobs.status,
      score: userJobs.score,
      createdAt: userJobs.createdAt,
      decidedAt: userJobs.decidedAt,
      hit: jobs.keywordsHit,
    })
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .where(eq(userJobs.userId, userId));
  const recent = rows.filter((r) => r.createdAt >= since);
  const decided = (s: string) =>
    rows.filter((r) => r.status === s && r.decidedAt && r.decidedAt >= since)
      .length;
  return {
    found: recent.length,
    strong: recent.filter((r) => (r.score ?? 0) >= STRONG).length,
    applied: decided('applied'),
    saved: decided('saved'),
    skipped: decided('skipped'),
    keywords: (profile?.keywords ?? []).map((keyword) => {
      const hits = recent.filter((r) => r.hit.includes(keyword));
      const scores = hits.flatMap((r) => (r.score === null ? [] : [r.score]));
      return {
        keyword,
        jobs: hits.length,
        strong: scores.filter((s) => s >= STRONG).length,
        avgScore: scores.length
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : 0,
      };
    }),
  };
}
