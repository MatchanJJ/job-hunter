import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  countCollectRuns,
  jobs,
  nextDetailBatch,
  recordDetailFailure,
  runs,
  saveJobDetail,
  upsertSearchHits,
} from '../src/index';
import { freshDb } from './setup';

const hit = (n: number) => ({
  id: `ojph_${n}`,
  url: `https://www.onlinejobs.ph/jobseekers/job/${n}`,
  title: `Job ${n}`,
});

describe('job queries', () => {
  it('insert then re-upsert does not duplicate and merges keywords', async () => {
    const db = await freshDb();
    expect(await upsertSearchHits(db, [], 'x')).toEqual({ inserted: 0 });
    expect(await upsertSearchHits(db, [hit(1), hit(2), hit(1)], 'va')).toEqual({
      inserted: 2,
    });
    await saveJobDetail(db, 'ojph_1', {
      title: 'Real',
      employmentType: 'Full Time',
      salary: '$5',
      hoursPerWeek: '40',
      description: 'd',
      pageText: 'p',
    });
    expect(await upsertSearchHits(db, [hit(2), hit(3)], 'admin')).toEqual({
      inserted: 1,
    });
    expect(await upsertSearchHits(db, [hit(2)], 'va')).toEqual({ inserted: 0 });
    const rows = await db.select().from(jobs).orderBy(jobs.id);
    expect(rows.map((r) => [r.id, [...r.keywordsHit].sort()])).toEqual([
      ['ojph_1', ['va']],
      ['ojph_2', ['admin', 'va']],
      ['ojph_3', ['admin']],
    ]);
    expect(rows.map((r) => r.detailStatus)).toEqual([
      'done',
      'pending',
      'pending',
    ]);
    expect(rows[0]).toMatchObject({
      title: 'Real',
      employmentType: 'Full Time',
      salary: '$5',
      hoursPerWeek: '40',
      description: 'd',
      pageText: 'p',
    });
  });

  it('nextDetailBatch respects limit and order', async () => {
    const db = await freshDb();
    await upsertSearchHits(db, [hit(1), hit(2), hit(3), hit(4)], 'k');
    await db.execute(
      sql`update jobs set found_at = now() - interval '1 hour' where id = 'ojph_3'`,
    );
    await saveJobDetail(db, 'ojph_4', {
      title: 't',
      employmentType: '',
      salary: '',
      hoursPerWeek: '',
      description: '',
      pageText: '',
    });
    expect(
      (await db.select().from(jobs).where(eq(jobs.id, 'ojph_4')))[0],
    ).toMatchObject({ employmentType: null, salary: null, hoursPerWeek: null });
    const batch = await nextDetailBatch(db, 2);
    expect(batch.map((b) => b.id)).toEqual(['ojph_2', 'ojph_1']);
    expect(batch[0]).toEqual({ id: 'ojph_2', url: hit(2).url, title: 'Job 2' });
  });

  it('nextDetailBatch skips pending jobs older than 10 days', async () => {
    const db = await freshDb();
    await upsertSearchHits(db, [hit(1), hit(2)], 'k');
    await db.execute(
      sql`update jobs set found_at = now() - interval '11 days' where id = 'ojph_1'`,
    );
    await db.execute(
      sql`update jobs set found_at = now() - interval '9 days' where id = 'ojph_2'`,
    );
    expect((await nextDetailBatch(db, 10)).map((b) => b.id)).toEqual([
      'ojph_2',
    ]);
  });

  it('fourth failure marks failed', async () => {
    const db = await freshDb();
    await upsertSearchHits(db, [hit(1)], 'k');
    const state = async () =>
      (await db.select().from(jobs).where(eq(jobs.id, 'ojph_1')))[0]!;
    for (let i = 1; i <= 3; i++) {
      await recordDetailFailure(db, 'ojph_1');
      expect(await state()).toMatchObject({
        detailAttempts: i,
        detailStatus: 'pending',
      });
    }
    await recordDetailFailure(db, 'ojph_1');
    expect(await state()).toMatchObject({
      detailAttempts: 4,
      detailStatus: 'failed',
    });
    expect(await nextDetailBatch(db, 10)).toEqual([]);
  });

  it('countCollectRuns counts only ok collect runs', async () => {
    const db = await freshDb();
    await db
      .insert(runs)
      .values([
        { stage: 'collect', ok: true },
        { stage: 'collect', ok: false },
        { stage: 'collect' },
        { stage: 'score', ok: true },
        { stage: 'collect', ok: true },
      ]);
    expect(await countCollectRuns(db)).toBe(2);
  });
});
