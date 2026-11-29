import type { JobDetail, SearchHit } from '@jh/core';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { jobs, runs } from '../schema';

/** Inserts new hits as pending and merges `keyword` into existing rows; returns rows actually inserted. */
export async function upsertSearchHits(
  db: Db,
  hits: SearchHit[],
  keyword: string,
): Promise<{ inserted: number }> {
  // Postgres rejects the same id twice in one ON CONFLICT DO UPDATE statement.
  const unique = [...new Map(hits.map((h) => [h.id, h])).values()];
  if (unique.length === 0) return { inserted: 0 };
  const rows = await db
    .insert(jobs)
    .values(
      unique.map((h) => ({
        id: h.id,
        url: h.url,
        title: h.title,
        detailStatus: 'pending' as const,
        keywordsHit: [keyword],
      })),
    )
    .onConflictDoUpdate({
      target: jobs.id,
      set: {
        keywordsHit: sql`(SELECT array_agg(DISTINCT k) FROM unnest(${jobs.keywordsHit} || excluded.keywords_hit) k)`,
        updatedAt: sql`now()`,
      },
    })
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  return { inserted: rows.filter((r) => r.inserted).length };
}

export async function nextDetailBatch(
  db: Db,
  limit: number,
): Promise<{ id: string; url: string; title: string }[]> {
  return (
    db
      .select({ id: jobs.id, url: jobs.url, title: jobs.title })
      .from(jobs)
      // 10 days matches the scoring/expiry window (TRD �7.3, FR-13), so detail fetches on older jobs are wasted.
      .where(
        and(
          eq(jobs.detailStatus, 'pending'),
          sql`${jobs.foundAt} > now() - interval '10 days'`,
        ),
      )
      .orderBy(desc(jobs.foundAt), desc(jobs.id))
      .limit(limit)
  );
}

export async function saveJobDetail(
  db: Db,
  id: string,
  d: JobDetail,
): Promise<void> {
  await db
    .update(jobs)
    .set({
      title: d.title,
      employmentType: d.employmentType || null,
      salary: d.salary || null,
      hoursPerWeek: d.hoursPerWeek || null,
      description: d.description,
      pageText: d.pageText,
      detailStatus: 'done',
    })
    .where(eq(jobs.id, id));
}

export async function recordDetailFailure(db: Db, id: string): Promise<void> {
  await db
    .update(jobs)
    .set({
      detailAttempts: sql`${jobs.detailAttempts} + 1`,
      detailStatus: sql`CASE WHEN ${jobs.detailAttempts} + 1 >= 4 THEN 'failed' ELSE ${jobs.detailStatus} END`,
    })
    .where(eq(jobs.id, id));
}

export async function countCollectRuns(db: Db): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(runs)
    .where(and(eq(runs.stage, 'collect'), eq(runs.ok, true)));
  return r?.n ?? 0;
}

export async function countPendingDetails(db: Db): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(jobs)
    .where(eq(jobs.detailStatus, 'pending'));
  return r?.n ?? 0;
}
