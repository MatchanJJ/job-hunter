import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { jobs, userJobs, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { importHistory, resolveUser } from './import-n8n-history';

const HEAD =
  'job_id,source,keyword,title,url,found_at,employment_type,salary,hours_per_week,skills,description,score,fit,reasons,red_flags,status,alerted_at,applied_at,updated_at';
const row = (o: Partial<Record<string, string>>) => {
  const r: Record<string, string> = {
    job_id: 'ojph_1',
    source: 'ojph',
    keyword: 'react',
    title: 'Dev',
    url: 'https://x.test/1',
    found_at: '2026-10-01T00:00:00Z',
    employment_type: '',
    salary: '',
    hours_per_week: '',
    skills: '',
    description: 'desc, with comma',
    score: '80',
    fit: 'strong',
    reasons: '',
    red_flags: '',
    status: 'scored',
    alerted_at: '',
    applied_at: '',
    updated_at: '2026-10-02T00:00:00Z',
    ...o,
  };
  return HEAD.split(',')
    .map((c) => `"${r[c]!.replaceAll('"', '""')}"`)
    .join(',');
};
const csv = (...rows: string[]) => [HEAD, ...rows].join('\n');

async function setup() {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 'g', email: 'Mark@X.test', name: 'M' })
    .returning({ id: users.id });
  return { db, userId: u!.id };
}

describe('resolveUser', () => {
  it('matches email case-insensitively and rejects unknown', async () => {
    const { db, userId } = await setup();
    expect(await resolveUser(db, ' mark@x.TEST ')).toBe(userId);
    await expect(resolveUser(db, 'no@x.test')).rejects.toThrow(/no user/i);
  });
});

describe('importHistory', () => {
  it('rejects mismatched headers listing only the names', async () => {
    const { db, userId } = await setup();
    const bad = csv(row({}))
      .replace('status,', 'Status,')
      .replace('fit,', 'Fit,');
    const p = importHistory(db, userId, bad, false);
    await expect(p).rejects.toThrow('CSV is missing columns: fit, status');
    await expect(p).rejects.not.toThrow(/ojph_1/);
    expect(await db.select().from(jobs)).toHaveLength(0);
  });

  it('ignores all-empty rows', async () => {
    const { db, userId } = await setup();
    const r = await importHistory(
      db,
      userId,
      csv(row({}), ',,,,,,,,,,,,,,,,,,'),
      true,
    );
    expect(r.skipped).toBe(0);
  });

  it('dry run writes nothing but reports counts', async () => {
    const { db, userId } = await setup();
    const c = csv(row({}), row({ job_id: 'ojph_2', status: 'new' }));
    const r = await importHistory(db, userId, c, true);
    expect(r).toEqual({
      jobsInserted: 2,
      jobsExisting: 0,
      userJobsWritten: 1,
      userJobsKept: 0,
      jobOnly: 1,
      skipped: 0,
    });
    expect(await db.select().from(jobs)).toHaveLength(0);
    expect(await db.select().from(userJobs)).toHaveLength(0);
  });

  it('real run writes with synced_at and sheet_row NULL; skips bad rows', async () => {
    const { db, userId } = await setup();
    const r = await importHistory(
      db,
      userId,
      csv(
        row({}),
        row({ job_id: '' }),
        row({ job_id: 'ojph_3', found_at: 'bad' }),
      ),
      false,
    );
    expect(r).toMatchObject({
      jobsInserted: 1,
      userJobsWritten: 1,
      skipped: 2,
    });
    const [uj] = await db.select().from(userJobs);
    expect(uj).toMatchObject({ syncedAt: null, sheetRow: null, score: 80 });
    expect(uj!.updatedAt).toEqual(new Date('2026-10-02T00:00:00Z'));
  });

  it('jobs: existing rows are untouched', async () => {
    const { db, userId } = await setup();
    await db
      .insert(jobs)
      .values({ id: 'ojph_1', url: 'new', title: 'Crawler', pageText: 'p' });
    const r = await importHistory(db, userId, csv(row({})), false);
    expect(r).toMatchObject({ jobsInserted: 0, jobsExisting: 1 });
    const [j] = await db.select().from(jobs);
    expect(j).toMatchObject({ title: 'Crawler', pageText: 'p' });
  });

  describe('user_jobs conflicts', () => {
    const seed = async (
      status: 'scored' | 'applied',
      decidedAt: Date | null,
    ) => {
      const { db, userId } = await setup();
      await db.insert(jobs).values({ id: 'ojph_1', url: 'u', title: 't' });
      await db.insert(userJobs).values({
        userId,
        jobId: 'ojph_1',
        status,
        decidedAt,
        score: 11,
        syncedAt: new Date(),
        sheetRow: 7,
      });
      return { db, userId };
    };
    const after = async (db: Awaited<ReturnType<typeof setup>>['db']) =>
      (
        await db.select().from(userJobs).where(eq(userJobs.jobId, 'ojph_1'))
      )[0]!;

    it('decided import beats undecided existing', async () => {
      const { db, userId } = await seed('scored', null);
      const r = await importHistory(
        db,
        userId,
        csv(row({ status: 'applied', score: '90' })),
        false,
      );
      expect(r).toMatchObject({ userJobsWritten: 1, userJobsKept: 0 });
      expect(await after(db)).toMatchObject({
        status: 'applied',
        score: 90,
        syncedAt: null,
        sheetRow: 7, // R90: keep the sheet line so sync updates it
      });
    });

    it('undecided import never beats decided existing', async () => {
      const { db, userId } = await seed('applied', new Date('2026-09-01Z'));
      const r = await importHistory(db, userId, csv(row({})), false);
      expect(r).toMatchObject({ userJobsWritten: 0, userJobsKept: 1 });
      expect(await after(db)).toMatchObject({
        status: 'applied',
        score: 11,
        sheetRow: 7,
      });
    });

    it('between decided rows the later decided_at wins', async () => {
      const older = await seed('applied', new Date('2026-09-01Z'));
      await importHistory(
        older.db,
        older.userId,
        csv(row({ status: 'skipped', updated_at: '2026-10-02T00:00:00Z' })),
        false,
      );
      expect((await after(older.db)).status).toBe('skipped');
      const newer = await seed('applied', new Date('2026-11-01Z'));
      const r = await importHistory(
        newer.db,
        newer.userId,
        csv(row({ status: 'skipped', updated_at: '2026-10-02T00:00:00Z' })),
        false,
      );
      expect(r.userJobsKept).toBe(1);
      expect((await after(newer.db)).status).toBe('applied');
    });

    it('two undecided rows keep the existing one', async () => {
      const { db, userId } = await seed('scored', null);
      const r = await importHistory(
        db,
        userId,
        csv(row({ score: '99' })),
        false,
      );
      expect(r.userJobsKept).toBe(1);
      expect(await after(db)).toMatchObject({ score: 11, sheetRow: 7 });
    });
  });
});
