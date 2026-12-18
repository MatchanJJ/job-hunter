import { and, desc, eq, inArray, lt, notExists, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { jobs, userJobs } from '../schema';

/** Structural shape of one LLM score entry; Task 13's zod ScoreEntry must be assignable to it. */
export type ScoreEntryInput = {
  job_id: string;
  score: number;
  fit: 'strong' | 'possible' | 'weak';
  reasons: string;
  red_flags: string;
  employment_type?: string;
  salary?: string;
  hours_per_week?: string;
  skills?: string[];
};

export type JobRow = {
  id: string;
  title: string;
  url: string;
  skills: string | null;
  description: string | null;
  pageText: string | null;
  keywordsHit: string[];
  foundAt: Date;
};

export type CandidateRow = Pick<
  JobRow,
  'id' | 'title' | 'skills' | 'description' | 'keywordsHit'
>;

const jobRow = {
  id: jobs.id,
  title: jobs.title,
  url: jobs.url,
  skills: jobs.skills,
  description: jobs.description,
  pageText: jobs.pageText,
  keywordsHit: jobs.keywordsHit,
  foundAt: jobs.foundAt,
};

export async function candidateJobs(
  db: Db,
  userId: string,
  sinceDays: number,
): Promise<CandidateRow[]> {
  // No pageText here: prefilter doesn't need it and it is large.
  return db
    .select({
      id: jobs.id,
      title: jobs.title,
      skills: jobs.skills,
      description: jobs.description,
      keywordsHit: jobs.keywordsHit,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.detailStatus, 'done'),
        sql`${jobs.foundAt} >= now() - make_interval(days => ${sinceDays})`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(userJobs)
            .where(
              and(eq(userJobs.jobId, jobs.id), eq(userJobs.userId, userId)),
            ),
        ),
      ),
    );
}

export async function insertMatches(
  db: Db,
  userId: string,
  jobIds: string[],
): Promise<number> {
  if (jobIds.length === 0) return 0;
  const rows = await db
    .insert(userJobs)
    .values(jobIds.map((jobId) => ({ userId, jobId })))
    .onConflictDoNothing()
    .returning({ jobId: userJobs.jobId });
  return rows.length;
}

export async function pickPending(
  db: Db,
  userId: string,
  limit: number,
): Promise<JobRow[]> {
  return db
    .select(jobRow)
    .from(userJobs)
    .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
    .where(
      and(
        eq(userJobs.userId, userId),
        eq(userJobs.status, 'pending'),
        lt(userJobs.scoreAttempts, 3),
        // One failed attempt per Manila day, so 3 attempts span 3 days however often the poll runs.
        sql`(${userJobs.scoreFailedAt} IS NULL OR ${userJobs.scoreFailedAt} < date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila')`,
        sql`${jobs.foundAt} >= now() - interval '10 days'`,
      ),
    )
    .orderBy(desc(jobs.foundAt), desc(jobs.id))
    .limit(limit);
}

export async function saveScores(
  db: Db,
  userId: string,
  entries: ScoreEntryInput[],
  model: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const e of entries) {
      const updated = await tx
        .update(userJobs)
        .set({
          status: 'scored',
          score: e.score,
          fit: e.fit,
          reasons: e.reasons,
          redFlags: e.red_flags,
          model,
          scoredAt: sql`now()`,
          syncedAt: null,
        })
        .where(
          and(
            eq(userJobs.userId, userId),
            eq(userJobs.jobId, e.job_id),
            eq(userJobs.status, 'pending'),
          ),
        )
        .returning({ jobId: userJobs.jobId });
      if (updated.length === 0) continue;
      // COALESCE keeps any value already on the shared job row (DATABASE-SCHEMA 3.2).
      const skills = e.skills?.length ? e.skills.join(', ') : null;
      await tx
        .update(jobs)
        .set({
          employmentType: sql`COALESCE(${jobs.employmentType}, ${e.employment_type ?? null}::text)`,
          salary: sql`COALESCE(${jobs.salary}, ${e.salary ?? null}::text)`,
          hoursPerWeek: sql`COALESCE(${jobs.hoursPerWeek}, ${e.hours_per_week ?? null}::text)`,
          skills: sql`COALESCE(${jobs.skills}, ${skills}::text)`,
        })
        .where(eq(jobs.id, e.job_id));
    }
  });
}

export async function recordScoreFailure(
  db: Db,
  userId: string,
  jobIds: string[],
): Promise<void> {
  if (jobIds.length === 0) return;
  await db
    .update(userJobs)
    .set({
      scoreAttempts: sql`${userJobs.scoreAttempts} + 1`,
      scoreFailedAt: sql`now()`,
      status: sql`CASE WHEN ${userJobs.scoreAttempts} + 1 >= 3 THEN 'score_failed'::user_job_status ELSE ${userJobs.status} END`,
      syncedAt: sql`CASE WHEN ${userJobs.scoreAttempts} + 1 >= 3 THEN NULL ELSE ${userJobs.syncedAt} END`,
    })
    .where(
      and(
        eq(userJobs.userId, userId),
        inArray(userJobs.jobId, jobIds),
        eq(userJobs.status, 'pending'),
      ),
    );
}

export async function recentFeedback(
  db: Db,
  userId: string,
): Promise<{ applied: string[]; skipped: string[] }> {
  const titles = async (status: 'applied' | 'skipped') =>
    (
      await db
        .select({ title: jobs.title })
        .from(userJobs)
        .innerJoin(jobs, eq(jobs.id, userJobs.jobId))
        .where(and(eq(userJobs.userId, userId), eq(userJobs.status, status)))
        .orderBy(sql`${userJobs.decidedAt} DESC NULLS LAST`)
        .limit(10)
    ).map((r) => r.title);
  return { applied: await titles('applied'), skipped: await titles('skipped') };
}

// Batch-stage exception to the per-user rule: expiry is time-based and spans every user.
export async function expireOld(db: Db, now: Date): Promise<number> {
  const rows = await db
    .update(userJobs)
    .set({ status: 'expired', syncedAt: null })
    .where(
      and(
        inArray(userJobs.status, [
          'pending',
          'scored',
          'alerted',
          'score_failed',
        ]),
        inArray(
          userJobs.jobId,
          db
            .select({ id: jobs.id })
            .from(jobs)
            .where(lt(jobs.foundAt, new Date(now.getTime() - 10 * 86_400_000))),
        ),
      ),
    )
    .returning({ jobId: userJobs.jobId });
  return rows.length;
}
