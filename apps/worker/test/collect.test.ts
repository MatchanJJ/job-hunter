import { readFileSync } from 'node:fs';
import { createLogger } from '@jh/core';
import { jobs, profiles, users, type Db } from '@jh/db';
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

async function seed(db: Db) {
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
    keywords: ['react', 'node'],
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
    const { fetcher, notifier, urls } = setup(fx('blocked.html'));
    const s = await runCollect({ db, fetcher, notifier, log });
    expect(s).toMatchObject({ keywords: 2, jobsFound: 0, newJobs: 0 });
    expect(notifier.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(notifier.notifyAdmins).toHaveBeenCalledWith(
      '🚨 Collect found 0 jobs across 2 keywords — possible block or layout change.',
    );
    expect(await db.select().from(jobs)).toHaveLength(0);
    expect(urls.every((u) => u.includes('jobsearch'))).toBe(true);
  });
});
