import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  candidateJobs,
  expireOld,
  insertMatches,
  jobs,
  listScoringUsers,
  llmKeys,
  pickPending,
  profiles,
  recentFeedback,
  recordScoreFailure,
  resetRateLimitedKeys,
  saveScores,
  setKeyStatus,
  userJobs,
  users,
} from '../src/index';
import { freshDb } from './setup';

const entry = (job_id: string, extra = {}) => ({
  job_id,
  score: 80,
  fit: 'strong' as const,
  reasons: 'r',
  red_flags: 'f',
  ...extra,
});

async function seedUser(db: Awaited<ReturnType<typeof freshDb>>, n = 1) {
  const [u] = await db
    .insert(users)
    .values({
      googleSub: `g${n}`,
      email: `u${n}@x.io`,
      name: `U${n}`,
      onboardedAt: new Date(),
    })
    .returning();
  await db.insert(profiles).values({
    userId: u!.id,
    profileText: 'a profile text long enough',
    keywords: ['va'],
  });
  return u!.id;
}

async function seedJobs(
  db: Awaited<ReturnType<typeof freshDb>>,
  rows: { id: string; foundAt?: Date; title?: string; salary?: string }[],
) {
  await db.insert(jobs).values(
    rows.map((r) => ({
      id: r.id,
      url: `https://x/${r.id}`,
      title: r.title ?? r.id,
      salary: r.salary,
      foundAt: r.foundAt ?? new Date(),
      detailStatus: 'done' as const,
    })),
  );
}

const getUj = async (db: Awaited<ReturnType<typeof freshDb>>, jobId: string) =>
  (await db.select().from(userJobs).where(eq(userJobs.jobId, jobId)))[0]!;

describe('scoring queries', () => {
  it('saveScores sets scored and nulls synced_at', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    await seedJobs(db, [{ id: 'a' }, { id: 'b' }]);
    await insertMatches(db, uid, ['a', 'b']);
    await db.update(userJobs).set({ syncedAt: new Date() });
    await db
      .update(userJobs)
      .set({ status: 'applied' })
      .where(eq(userJobs.jobId, 'b'));
    await saveScores(db, uid, [entry('a'), entry('b')], 'm1');
    const a = await getUj(db, 'a');
    expect(a).toMatchObject({
      status: 'scored',
      score: 80,
      fit: 'strong',
      reasons: 'r',
      redFlags: 'f',
      model: 'm1',
      syncedAt: null,
    });
    expect(a.scoredAt).not.toBeNull();
    expect((await getUj(db, 'b')).status).toBe('applied'); // non-pending untouched
  });

  it('saveScores fills job salary only when null', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    await seedJobs(db, [{ id: 'a', salary: '$5' }, { id: 'b' }]);
    await insertMatches(db, uid, ['a', 'b']);
    const ai = {
      employment_type: 'Full Time',
      salary: '$9',
      hours_per_week: '40',
      skills: ['x', 'y'],
    };
    await saveScores(db, uid, [entry('a', ai), entry('b', ai)], 'm');
    const [a, b] = [
      await db.select().from(jobs).where(eq(jobs.id, 'a')),
      await db.select().from(jobs).where(eq(jobs.id, 'b')),
    ];
    expect(a[0]).toMatchObject({
      salary: '$5',
      employmentType: 'Full Time',
      hoursPerWeek: '40',
      skills: 'x, y',
    });
    expect(b[0]).toMatchObject({ salary: '$9' });
  });

  it('third failure → score_failed; pickPending filters attempts, orders newest first, limits', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const d = (n: number) => new Date(Date.now() - n * 3_600_000);
    await seedJobs(db, [
      { id: 'old', foundAt: d(3) },
      { id: 'mid', foundAt: d(2) },
      { id: 'new', foundAt: d(1) },
    ]);
    await insertMatches(db, uid, ['old', 'mid', 'new']);
    expect((await pickPending(db, uid, 10)).map((j) => j.id)).toEqual([
      'new',
      'mid',
      'old',
    ]);
    expect((await pickPending(db, uid, 2)).map((j) => j.id)).toEqual([
      'new',
      'mid',
    ]);
    await recordScoreFailure(db, uid, ['new']);
    // A failed job sits out the rest of the Manila day, then comes back.
    expect((await pickPending(db, uid, 10)).map((j) => j.id)).toEqual([
      'mid',
      'old',
    ]);
    await db
      .update(userJobs)
      .set({ scoreFailedAt: new Date(Date.now() - 86_400_000) });
    expect((await pickPending(db, uid, 10)).map((j) => j.id)).toEqual([
      'new',
      'mid',
      'old',
    ]);
    await recordScoreFailure(db, uid, ['new']);
    expect(await getUj(db, 'new')).toMatchObject({
      status: 'pending',
      scoreAttempts: 2,
    });
    await db.update(userJobs).set({ syncedAt: new Date() });
    await recordScoreFailure(db, uid, ['new']);
    expect(await getUj(db, 'new')).toMatchObject({
      status: 'score_failed',
      scoreAttempts: 3,
      syncedAt: null,
    });
    expect((await pickPending(db, uid, 10)).map((j) => j.id)).toEqual([
      'mid',
      'old',
    ]);
  });

  it('pickPending skips jobs found more than 10 days ago and still returns pageText', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    await seedJobs(db, [
      { id: 'fresh' },
      { id: 'stale', foundAt: new Date(Date.now() - 11 * 86_400_000) },
    ]);
    await db.update(jobs).set({ pageText: 'body' }).where(eq(jobs.id, 'fresh'));
    await insertMatches(db, uid, ['fresh', 'stale']);
    const rows = await pickPending(db, uid, 10);
    expect(rows.map((j) => j.id)).toEqual(['fresh']);
    expect(rows[0]!.pageText).toBe('body');
  });

  it('insertMatches counts and is idempotent; candidateJobs skips matched, old and undetailed', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    await seedJobs(db, [
      { id: 'a' },
      { id: 'b' },
      { id: 'old', foundAt: new Date(Date.now() - 20 * 86_400_000) },
    ]);
    await db.insert(jobs).values({ id: 'p', url: 'u', title: 'p' });
    expect((await candidateJobs(db, uid, 10)).map((j) => j.id).sort()).toEqual([
      'a',
      'b',
    ]);
    expect(await candidateJobs(db, uid, 10)).toSatisfy((rows: object[]) =>
      rows.every((r) => !('pageText' in r)),
    );
    expect(await insertMatches(db, uid, [])).toBe(0);
    expect(await insertMatches(db, uid, ['a'])).toBe(1);
    expect(await insertMatches(db, uid, ['a', 'b'])).toBe(1);
    expect(await candidateJobs(db, uid, 10)).toEqual([]);
  });

  it('expireOld only touches undecided statuses', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const now = new Date('2026-06-20T00:00:00Z');
    const old = new Date('2026-06-01T00:00:00Z');
    const ids = [
      'pending',
      'scored',
      'alerted',
      'score_failed',
      'applied',
      'saved',
      'skipped',
    ] as const;
    await seedJobs(db, [
      ...ids.map((id) => ({ id, foundAt: old })),
      { id: 'fresh', foundAt: now },
    ]);
    await insertMatches(db, uid, [...ids, 'fresh']);
    for (const s of ids)
      await db.update(userJobs).set({ status: s }).where(eq(userJobs.jobId, s));
    expect(await expireOld(db, now)).toBe(4);
    const rows = await db.select().from(userJobs);
    const st = Object.fromEntries(rows.map((r) => [r.jobId, r.status]));
    expect(st).toMatchObject({
      pending: 'expired',
      scored: 'expired',
      alerted: 'expired',
      score_failed: 'expired',
      applied: 'applied',
      saved: 'saved',
      skipped: 'skipped',
      fresh: 'pending',
    });
  });

  it('recentFeedback returns the last 10 per decision, newest first', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const ids = Array.from({ length: 12 }, (_, i) => `j${i}`);
    await seedJobs(
      db,
      ids.map((id) => ({ id, title: `T-${id}` })),
    );
    await insertMatches(db, uid, ids);
    for (const [i, id] of ids.entries())
      await db
        .update(userJobs)
        .set({ status: 'applied', decidedAt: new Date(2026, 0, 1 + i) })
        .where(eq(userJobs.jobId, id));
    const fb = await recentFeedback(db, uid);
    expect(fb.applied).toHaveLength(10);
    expect(fb.applied[0]).toBe('T-j11');
    expect(fb.applied[9]).toBe('T-j2');
    expect(fb.skipped).toEqual([]);
  });

  it('listScoringUsers excludes users whose only key is invalid; setKeyStatus and reset', async () => {
    const db = await freshDb();
    const u1 = await seedUser(db, 1);
    const u2 = await seedUser(db, 2);
    const key = (
      userId: string,
      priority: number,
      provider: 'groq' | 'gemini',
      status: 'ok' | 'invalid' | 'rate_limited',
    ) => ({
      userId,
      priority,
      provider,
      status,
      keyEnc: 'e',
      keyVersion: 1,
      last4: 'abcd',
      model: 'm',
    });
    await db
      .insert(llmKeys)
      .values([
        key(u1, 2, 'gemini', 'ok'),
        key(u1, 1, 'groq', 'rate_limited'),
        key(u2, 1, 'groq', 'invalid'),
      ]);
    const list = await listScoringUsers(db);
    expect(list.map((u) => u.userId)).toEqual([u1]);
    expect(list[0]!.keys.map((k) => k.priority)).toEqual([1, 2]);
    expect(list[0]!.profile.minScore).toBe(75);

    await resetRateLimitedKeys(db);
    const [k1] = await db
      .select()
      .from(llmKeys)
      .where(eq(llmKeys.priority, 1))
      .then((r) => r.filter((k) => k.userId === u1));
    expect(k1!.status).toBe('ok');
    await setKeyStatus(db, k1!.id, 'rate_limited', 'x'.repeat(300));
    let r = (await db.select().from(llmKeys).where(eq(llmKeys.id, k1!.id)))[0]!;
    expect([r.status, r.lastError?.length, r.lastOkAt]).toEqual([
      'rate_limited',
      200,
      null,
    ]);
    await setKeyStatus(db, k1!.id, 'ok');
    r = (await db.select().from(llmKeys).where(eq(llmKeys.id, k1!.id)))[0]!;
    expect([r.status, r.lastError]).toEqual(['ok', null]);
    expect(r.lastOkAt).not.toBeNull();
  });

  it('queries for user A never touch or expose user B rows on the same job', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedJobs(db, [{ id: 'j', title: 'T-j' }]);
    await insertMatches(db, a, ['j']);
    expect((await candidateJobs(db, b, 10)).map((j) => j.id)).toEqual(['j']);
    await insertMatches(db, b, ['j']);
    const rowB = async () =>
      (await db.select().from(userJobs).where(eq(userJobs.userId, b)))[0]!;
    const before = await rowB();

    await recordScoreFailure(db, a, ['j']);
    await recordScoreFailure(db, a, ['j']);
    await recordScoreFailure(db, a, ['j']);
    expect(await rowB()).toEqual(before);
    expect((await pickPending(db, b, 10)).map((j) => j.id)).toEqual(['j']);
    expect(await pickPending(db, a, 10)).toEqual([]);

    await db
      .update(userJobs)
      .set({ status: 'pending', scoreAttempts: 0 })
      .where(eq(userJobs.userId, a));
    await saveScores(db, a, [entry('j')], 'm');
    expect(await rowB()).toEqual(before);

    await db
      .update(userJobs)
      .set({ status: 'applied', decidedAt: new Date() })
      .where(eq(userJobs.userId, a));
    expect(await recentFeedback(db, b)).toEqual({ applied: [], skipped: [] });
    expect((await recentFeedback(db, a)).applied).toEqual(['T-j']);
  });
});
