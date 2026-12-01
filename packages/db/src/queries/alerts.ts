import type { AlertJob } from '@jh/core';
import { and, asc, desc, eq, gte, isNull } from 'drizzle-orm';
import type { Db } from '../client';
import { jobs, profiles, telegramLinks, userJobs, users } from '../schema';

// Batch query across users (like expireOld): the alert job serves every user in one pass.
export async function pendingAlerts(
  db: Db,
): Promise<{ userId: string; chatId: number; job: AlertJob }[]> {
  const rows = await db
    .select({
      userId: userJobs.userId,
      chatId: telegramLinks.chatId,
      id: jobs.id,
      title: jobs.title,
      url: jobs.url,
      employmentType: jobs.employmentType,
      salary: jobs.salary,
      hoursPerWeek: jobs.hoursPerWeek,
      score: userJobs.score,
      fit: userJobs.fit,
      reasons: userJobs.reasons,
      redFlags: userJobs.redFlags,
    })
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .innerJoin(users, eq(users.id, userJobs.userId))
    .innerJoin(profiles, eq(profiles.userId, userJobs.userId))
    .innerJoin(telegramLinks, eq(telegramLinks.userId, userJobs.userId))
    .where(
      and(
        eq(userJobs.status, 'scored'),
        gte(userJobs.score, profiles.minScore),
        isNull(userJobs.alertedAt),
        eq(users.status, 'active'),
        eq(profiles.alertsPaused, false),
        eq(telegramLinks.status, 'active'),
      ),
    )
    .orderBy(asc(userJobs.userId), desc(userJobs.score));
  return rows.map((r) => ({
    userId: r.userId,
    chatId: Number(r.chatId),
    job: {
      id: r.id,
      title: r.title,
      url: r.url,
      score: r.score ?? 0,
      fit: r.fit ?? 'weak',
      reasons: r.reasons ?? '',
      redFlags: r.redFlags ?? '',
      ...(r.employmentType ? { employmentType: r.employmentType } : {}),
      ...(r.salary ? { salary: r.salary } : {}),
      ...(r.hoursPerWeek ? { hoursPerWeek: r.hoursPerWeek } : {}),
    },
  }));
}

/** Only flips a row still 'scored', so a Skip pressed meanwhile is never overwritten. */
export async function markAlerted(
  db: Db,
  userId: string,
  jobId: string,
  now: Date,
): Promise<void> {
  await db
    .update(userJobs)
    .set({ status: 'alerted', alertedAt: now, syncedAt: null })
    .where(
      and(
        eq(userJobs.userId, userId),
        eq(userJobs.jobId, jobId),
        eq(userJobs.status, 'scored'),
      ),
    );
}
