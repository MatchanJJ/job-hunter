import { readFileSync } from 'node:fs';
import { createLogger, FetchError } from '@jh/core';
import { jobs, profiles, upsertSearchHits, users, type Db } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { describe, expect, it, vi } from 'vitest';
import { runCollect } from '../src/jobs/collect';

const fx = (n: string) =>
  readFileSync(
    new URL(`../../../packages/core/test/fixtures/${n}`, import.meta.url),
    'utf8',
  );
const log = createLogger({ level: 'silent' });

function setup(search: string) {
  const urls: string[] = [];
  const fetcher = {
    get: async (url: string) => {
      urls.push(url);
      return url.includes('jobsearch') ? search : fx('job-1.html');
    },
  };
  const notifier = { notify: vi.fn(), notifyAdmins: vi.fn(async () => {}) };
  return { urls, fetcher, notifier };
}

async function seed(db: Db, keywords = ['react', 'node']) {
  const [u] = await db
    .insert(users)
    .values({
      googleSub: 'g',
      email: 'a@x.test',
      name: 'A',
      onboardedAt: new Date(),
    })
    .returning({ id: users.id });
  await db.insert(profiles).values({
    userId: u!.id,
    profileText: 'x'.repeat(30),
    keywords,
  });
}

describe('runCollect', () => {
  it('collect stores hits and details from fixtures', async () => {
    const db = await freshDb();
    await seed(db);
    const { fetcher, notifier, urls } = setup(fx('search-react.html'));
    const s = await runCollect({ db, fetcher, notifier, log });
    const rows = await db.select().from(jobs);
    expect(s).toMatchObject({
      keywords: 2,
      searchPages: 2,
      newJobs: rows.length,
      detailsFetched: rows.length,
      detailsPending: 0,
    });
    expect(s.jobsFound).toBeGreaterThanOrEqual(2 * rows.length);
    expect(rows.every((r) => r.detailStatus === 'done')).toBe(true);
    expect(urls[0]).toBe(
      'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=node',
    );
    expect(notifier.notifyAdmins).not.toHaveBeenCalled();
  });

  it('detail cap leaves overflow pending', async () => {
    const db = await freshDb();
    await seed(db);
    const { fetcher, notifier } = setup(fx('search-react.html'));
    const s = await runCollect({ db, fetcher, notifier, log, detailCap: 1 });
    expect(s.detailsFetched).toBe(1);
    expect(s.detailsPending).toBe(s.newJobs - 1);
    expect(s.detailsPending).toBeGreaterThan(0);
  });

  it('zero results alerts admin and writes nothing', async () => {
    const db = await freshDb();
    await seed(db);
    await upsertSearchHits(
      db,
      [
        {
          id: 'ojph_9',
          url: 'https://www.onlinejobs.ph/jobseekers/job/9',
          title: 'Old',
        },
      ],
      'old',
    );
    const before = (await db.select().from(jobs))[0]!;
    const { fetcher, notifier, urls } = setup(fx('blocked.html'));
    const s = await runCollect({ db, fetcher, notifier, log });
    expect(s).toMatchObject({ keywords: 2, jobsFound: 0, newJobs: 0 });
    expect(notifier.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(notifier.notifyAdmins).toHaveBeenCalledWith(
      '🚨 Collect found 0 jobs across 2 keywords — possible block or layout change.',
    );
    const rows = await db.select().from(jobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      keywordsHit: before.keywordsHit,
      detailAttempts: before.detailAttempts,
      updatedAt: before.updatedAt,
    });
    expect(urls.every((u) => u.includes('jobsearch'))).toBe(true);
  });

  it('429 on the 2nd keyword stops everything, keeps saved hits and fails', async () => {
    const db = await freshDb();
    await seed(db, ['a', 'b', 'c']);
    const { notifier } = setup('');
    const urls: string[] = [];
    const fetcher = {
      get: async (url: string) => {
        urls.push(url);
        if (urls.length === 2) throw new FetchError(url, 429);
        return fx('search-react.html');
      },
    };
    await expect(runCollect({ db, fetcher, notifier, log })).rejects.toThrow(
      'OnlineJobs.ph returned 429 — collect stopped early',
    );
    expect(urls).toHaveLength(2);
    const rows = await db.select().from(jobs);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.detailStatus === 'pending')).toBe(true);
    expect(notifier.notifyAdmins).not.toHaveBeenCalled();
  });

  it('403 on a detail page stops the detail loop without counting an attempt', async () => {
    const db = await freshDb();
    await seed(db);
    const urls: string[] = [];
    const { notifier } = setup('');
    const fetcher = {
      get: async (url: string) => {
        urls.push(url);
        if (!url.includes('jobsearch')) throw new FetchError(url, 403);
        return fx('search-react.html');
      },
    };
    await expect(runCollect({ db, fetcher, notifier, log })).rejects.toThrow(
      /returned 403/,
    );
    expect(urls.filter((u) => !u.includes('jobsearch'))).toHaveLength(1);
    const rows = await db.select().from(jobs);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every((r) => r.detailAttempts === 0)).toBe(true);
  });
});
