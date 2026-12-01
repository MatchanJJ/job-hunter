import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  createLinkToken,
  decideJob,
  findUserByTgUser,
  getTelegramLink,
  jobs,
  latestLinkTokenState,
  linkTokens,
  markActive,
  markBlocked,
  profiles,
  redeemLinkToken,
  setAlertsPaused,
  stats,
  telegramLinks,
  topJobs,
  userJobs,
  users,
} from '../src/index';
import { freshDb } from './setup';

type TDb = Awaited<ReturnType<typeof freshDb>>;
const NOW = new Date('2026-03-10T12:00:00Z');
const min = (m: number) => new Date(NOW.getTime() + m * 60_000);
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

async function seedUser(db: TDb, n = 1) {
  const [u] = await db
    .insert(users)
    .values({ googleSub: `g${n}`, email: `u${n}@x.io`, name: `U${n}` })
    .returning();
  await db.insert(profiles).values({
    userId: u!.id,
    profileText: 'a profile text long enough',
    keywords: ['va'],
  });
  return u!.id;
}

async function seedUj(
  db: TDb,
  userId: string,
  jobId: string,
  v: Partial<typeof userJobs.$inferInsert> = {},
) {
  await db
    .insert(jobs)
    .values({ id: jobId, url: `https://x/${jobId}`, title: `T ${jobId}` })
    .onConflictDoNothing();
  await db.insert(userJobs).values({ userId, jobId, ...v });
}

const getUj = async (db: TDb, userId: string, jobId: string) =>
  (await db.select().from(userJobs).where(eq(userJobs.jobId, jobId))).find(
    (r) => r.userId === userId,
  )!;

const chat = (n: number) => ({ chatId: 100 + n, tgUserId: 200 + n });

describe('telegram queries', () => {
  it('token expires after 30 min', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const t = await createLinkToken(db, uid, NOW);
    expect(t).toHaveLength(43);
    const [row] = await db.select().from(linkTokens);
    expect(row!.expiresAt).toEqual(min(30));
    expect(await redeemLinkToken(db, t, chat(1), min(31))).toBeNull();
    expect(await redeemLinkToken(db, t, chat(1), min(29))).toEqual({
      userId: uid,
    });
  });

  it('token single use', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const t = await createLinkToken(db, uid, NOW);
    expect(await redeemLinkToken(db, t, chat(1), min(1))).toEqual({
      userId: uid,
    });
    expect(await redeemLinkToken(db, t, chat(2), min(2))).toBeNull();
    expect((await getTelegramLink(db, uid))!.status).toBe('active');
    expect((await findUserByTgUser(db, 201))?.userId).toBe(uid);
    expect(await findUserByTgUser(db, 202)).toBeNull();
  });

  it('redeem sets onboarded_at', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    const t = await createLinkToken(db, uid, NOW);
    await redeemLinkToken(db, t, { ...chat(1), username: 'bob' }, min(1));
    const u = (await db.select().from(users))[0]!;
    expect(u.onboardedAt).toEqual(min(1));
    expect(await getTelegramLink(db, uid)).toEqual({
      username: 'bob',
      status: 'active',
    });
    // relink keeps the first onboarded_at
    const t2 = await createLinkToken(db, uid, min(2));
    await redeemLinkToken(db, t2, chat(1), min(3));
    expect((await db.select().from(users))[0]!.onboardedAt).toEqual(min(1));
  });

  it("decideJob false for another user's job", async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedUj(db, a, 'j1');
    expect(await decideJob(db, b, 'j1', 'applied', NOW)).toBe(false);
    expect((await getUj(db, a, 'j1')).status).toBe('pending');
  });

  it('decideJob works on expired row', async () => {
    const db = await freshDb();
    const a = await seedUser(db);
    await seedUj(db, a, 'j1', { status: 'expired', syncedAt: NOW });
    expect(await decideJob(db, a, 'j1', 'saved', NOW)).toBe(true);
    expect(await decideJob(db, a, 'j1', 'saved', min(1))).toBe(true);
    const r = await getUj(db, a, 'j1');
    expect(r.status).toBe('saved');
    expect(r.decidedAt).toEqual(min(1));
    expect(r.syncedAt).toBeNull();
  });

  it("redeem replaces another user's link for the same chat", async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await redeemLinkToken(db, await createLinkToken(db, a, NOW), chat(1), NOW);
    await redeemLinkToken(
      db,
      await createLinkToken(db, b, NOW),
      chat(1),
      min(1),
    );
    expect(await getTelegramLink(db, a)).toBeNull();
    expect((await findUserByTgUser(db, 201))?.userId).toBe(b);
    expect(await db.select().from(telegramLinks)).toHaveLength(1);
  });

  it('redeem sets status active again for a blocked link', async () => {
    const db = await freshDb();
    const a = await seedUser(db);
    await redeemLinkToken(db, await createLinkToken(db, a, NOW), chat(1), NOW);
    await markBlocked(db, a);
    expect((await getTelegramLink(db, a))!.status).toBe('blocked');
    expect((await findUserByTgUser(db, 201))?.status).toBe('blocked');
    await redeemLinkToken(
      db,
      await createLinkToken(db, a, min(1)),
      chat(1),
      min(2),
    );
    expect((await getTelegramLink(db, a))!.status).toBe('active');
  });

  it('markActive reverses markBlocked', async () => {
    const db = await freshDb();
    const a = await seedUser(db);
    await redeemLinkToken(db, await createLinkToken(db, a, NOW), chat(1), NOW);
    await markBlocked(db, a);
    await markActive(db, a);
    expect((await getTelegramLink(db, a))!.status).toBe('active');
  });

  it('setAlertsPaused toggles the profile flag', async () => {
    const db = await freshDb();
    const a = await seedUser(db);
    await setAlertsPaused(db, a, true);
    expect((await db.select().from(profiles))[0]!.alertsPaused).toBe(true);
    await setAlertsPaused(db, a, false);
    expect((await db.select().from(profiles))[0]!.alertsPaused).toBe(false);
  });

  it('topJobs order, window and status filter', async () => {
    const db = await freshDb();
    const a = await seedUser(db);
    const s = (
      score: number,
      d: number,
      status: 'scored' | 'alerted' | 'saved' | 'applied' | 'skipped' = 'scored',
    ) => ({
      status,
      score,
      fit: 'strong' as const,
      reasons: 'r',
      redFlags: 'f',
      scoredAt: day(d),
    });
    await seedUj(db, a, 'low', s(70, 1));
    await seedUj(db, a, 'hi-old', s(90, 2));
    await seedUj(db, a, 'hi-new', s(90, 1, 'alerted'));
    await seedUj(db, a, 'saved', s(80, 3, 'saved'));
    await seedUj(db, a, 'stale', s(99, 8));
    await seedUj(db, a, 'applied', s(95, 1, 'applied'));
    await seedUj(db, a, 'skipped', s(95, 1, 'skipped'));
    const top = await topJobs(db, a, 7, 3, NOW);
    expect(top.map((j) => j.id)).toEqual(['hi-new', 'hi-old', 'saved']);
    expect(top[0]).toMatchObject({
      title: 'T hi-new',
      url: 'https://x/hi-new',
      score: 90,
      fit: 'strong',
      reasons: 'r',
      redFlags: 'f',
    });
  });

  it('stats counts', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedUj(db, a, 'j1', { status: 'applied', createdAt: day(1) });
    await seedUj(db, a, 'j2', { status: 'applied', createdAt: day(20) });
    await seedUj(db, a, 'j3', { status: 'scored', createdAt: day(2) });
    await seedUj(db, a, 'j4', { status: 'scored', createdAt: day(30) });
    await seedUj(db, b, 'j1', { status: 'applied', createdAt: day(1) });
    const s = await stats(db, a, NOW);
    expect(s.appliedAllTime).toBe(2);
    expect(s.last7).toEqual({
      pending: 0,
      scored: 1,
      alerted: 0,
      applied: 1,
      saved: 0,
      skipped: 0,
      expired: 0,
      score_failed: 0,
    });
  });

  it("decideJob never touches another user's row on the same job", async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedUj(db, a, 'j1', { status: 'alerted' });
    await seedUj(db, b, 'j1', { status: 'alerted', syncedAt: NOW });
    expect(await decideJob(db, a, 'j1', 'skipped', min(1))).toBe(true);
    const rb = await getUj(db, b, 'j1');
    expect(rb.status).toBe('alerted');
    expect(rb.decidedAt).toBeNull();
    expect(rb.syncedAt).toEqual(NOW);
  });
});

describe('latestLinkTokenState', () => {
  it('null without tokens; reports the newest token only', async () => {
    const db = await freshDb();
    const uid = await seedUser(db);
    expect(await latestLinkTokenState(db, uid)).toBeNull();
    const old = await createLinkToken(db, uid, NOW);
    await redeemLinkToken(db, old, { chatId: 1, tgUserId: 1 }, NOW);
    await createLinkToken(db, uid, min(5));
    expect(await latestLinkTokenState(db, uid)).toEqual({
      usedAt: null,
      expiresAt: min(35),
    });
  });
});
