import { describe, expect, it } from 'vitest';
import { jobs, linkTokens, runs, userJobs, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { runHousekeeping } from '../src/jobs/housekeeping';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const ago = (d: number) => new Date(NOW - d * 86_400_000);

describe('runHousekeeping', () => {
  it('nulls page_text after 30 days and deletes runs after 90', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g', email: 'a@x.test', name: 'A' })
      .returning({ id: users.id });
    const job = (id: string, d: number) => ({
      id,
      url: 'u',
      title: 't',
      pageText: 'text',
      foundAt: ago(d),
    });
    await db.insert(jobs).values([job('old', 31), job('new', 29)]);
    await db.insert(runs).values([
      { stage: 's', startedAt: ago(91) },
      { stage: 's', startedAt: ago(89) },
    ]);
    const tok = (token: string, extra: object) => ({
      token,
      userId: u!.id,
      expiresAt: ago(-5),
      ...extra,
    });
    await db
      .insert(linkTokens)
      .values([
        tok('expired-old', { expiresAt: ago(2) }),
        tok('expired-recent', { expiresAt: ago(0.5) }),
        tok('used-old', { usedAt: ago(2) }),
        tok('used-recent', { usedAt: ago(0.5) }),
        tok('live', {}),
      ]);

    const r = await runHousekeeping({ db, now: () => NOW });
    expect(r).toEqual({ jobs: 0, tokens: 2, runs: 1, pageTexts: 1 });
    const pt = await db.select({ id: jobs.id, t: jobs.pageText }).from(jobs);
    expect(Object.fromEntries(pt.map((j) => [j.id, j.t]))).toEqual({
      old: null,
      new: 'text',
    });
    expect(await db.select().from(runs)).toHaveLength(1);
    const left = await db.select({ t: linkTokens.token }).from(linkTokens);
    expect(left.map((l) => l.t).sort()).toEqual([
      'expired-recent',
      'live',
      'used-recent',
    ]);
    // idempotent: a second pass touches nothing
    expect(await runHousekeeping({ db, now: () => NOW })).toEqual({
      jobs: 0,
      tokens: 0,
      runs: 0,
      pageTexts: 0,
    });
  });

  it('deletes jobs past retention with their matches, keeping applied and saved', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g', email: 'a@x.test', name: 'A' })
      .returning({ id: users.id });
    const job = (id: string, d: number) => ({
      id,
      url: 'u',
      title: 't',
      foundAt: ago(d),
    });
    await db
      .insert(jobs)
      .values([
        job('old', 91),
        job('applied', 91),
        job('saved', 91),
        job('recent', 89),
      ]);
    await db.insert(userJobs).values([
      { userId: u!.id, jobId: 'old', status: 'skipped' as const },
      { userId: u!.id, jobId: 'applied', status: 'applied' as const },
      { userId: u!.id, jobId: 'saved', status: 'saved' as const },
      { userId: u!.id, jobId: 'recent', status: 'scored' as const },
    ]);

    const r = await runHousekeeping({ db, retentionDays: 90, now: () => NOW });
    expect(r.jobs).toBe(1);
    const left = await db.select({ id: jobs.id }).from(jobs);
    expect(left.map((j) => j.id).sort()).toEqual([
      'applied',
      'recent',
      'saved',
    ]);
    const matches = await db.select({ id: userJobs.jobId }).from(userJobs);
    expect(matches.map((m) => m.id).sort()).toEqual([
      'applied',
      'recent',
      'saved',
    ]);
  });
});
