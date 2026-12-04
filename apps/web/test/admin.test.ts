import { randomUUID } from 'node:crypto';
import {
  adminOverview,
  finishRun,
  llmKeys,
  profiles,
  startRun,
  users,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { describe, expect, it } from 'vitest';
import { assertAdmin, createInviteFor } from '../src/lib/admin';

async function setup() {
  const db = await freshDb();
  const [a] = await db
    .insert(users)
    .values({
      googleSub: 'a',
      email: 'a@example.com',
      name: 'Ann',
      role: 'admin',
    })
    .returning({ id: users.id });
  const [m] = await db
    .insert(users)
    .values({ googleSub: 'm', email: 'm@example.com', name: 'Max' })
    .returning({ id: users.id });
  return { db, admin: a!.id, member: m!.id };
}

describe('admin', () => {
  it('non-admin gets 404', async () => {
    const { db, admin, member } = await setup();
    await expect(assertAdmin(db, member)).rejects.toThrow();
    await expect(assertAdmin(db, undefined)).rejects.toThrow();
    await expect(assertAdmin(db, randomUUID())).rejects.toThrow();
    await expect(assertAdmin(db, admin)).resolves.toEqual({
      uid: admin,
      role: 'admin',
    });
    await expect(createInviteFor(db, member, 7)).rejects.toThrow();
  });

  it('overview contains no profile/job fields', async () => {
    const { db } = await setup();
    const o = await adminOverview(db);
    expect(o.users).toHaveLength(2);
    for (const u of o.users)
      expect(Object.keys(u).sort()).toEqual(
        [
          'id',
          'name',
          'email',
          'role',
          'status',
          'createdAt',
          'onboardedAt',
          'keyOk',
          'telegramStatus',
          'googleStatus',
          'lastScoredAt',
          'profileOk',
          'keysWorking',
        ].sort(),
      );
  });

  it('overview says whether each user has set up a profile, never what it says', async () => {
    const { db, member } = await setup();
    await db.insert(profiles).values({
      userId: member,
      profileText: 'A private profile text nobody else sees.',
      keywords: ['react'],
    });
    const o = await adminOverview(db);
    const byId = Object.fromEntries(o.users.map((u) => [u.id, u]));
    expect(byId[member]!.profileOk).toBe(true);
    expect(o.users.filter((u) => u.id !== member)[0]!.profileOk).toBe(false);
    expect(JSON.stringify(o)).not.toContain('private profile');
  });

  it('counts only working keys, so a broken one shows', async () => {
    const { db, member } = await setup();
    const key = (
      provider: 'groq' | 'gemini',
      priority: 1 | 2,
      status: 'ok' | 'invalid' | 'rate_limited',
    ) => ({
      userId: member,
      provider,
      priority,
      keyEnc: 'x',
      keyVersion: 1,
      last4: 'abcd',
      model: 'm',
      status,
    });
    await db
      .insert(llmKeys)
      .values([key('groq', 1, 'ok'), key('gemini', 2, 'invalid')]);
    const count = async () =>
      (await adminOverview(db)).users.find((u) => u.id === member)!.keysWorking;
    expect(await count()).toBe(1);
    await db.update(llmKeys).set({ status: 'rate_limited' });
    // Rate limits pass by themselves, so they still count as working.
    expect(await count()).toBe(2);
  });

  it('overview reports invites and one entry per stage', async () => {
    const { db, admin, member } = await setup();
    const code = await createInviteFor(db, admin, null);
    const ok = await startRun(db, 'score');
    await finishRun(db, ok, { ok: true, stats: { scored: 3 } });
    const bad = await startRun(db, 'score');
    await finishRun(db, bad, { ok: false, stats: { scored: 0 }, error: 'x' });
    await startRun(db, 'collect');
    void member;
    const o = await adminOverview(db);
    expect(o.invites).toEqual([
      expect.objectContaining({ code, usedByName: null, expiresAt: null }),
    ]);
    expect(o.runs.map((r) => r.stage).sort()).toEqual(['collect', 'score']);
    const s = o.runs.find((r) => r.stage === 'score')!;
    expect(s.lastOk).toBeInstanceOf(Date);
    expect(s.lastFail).toBeInstanceOf(Date);
    expect(s.stats).toEqual({ scored: 0 });
    expect(o.runs.find((r) => r.stage === 'collect')!.lastOk).toBeNull();
  });

  it('create invite returns XXXX-XXXX', async () => {
    const { db, admin } = await setup();
    expect(await createInviteFor(db, admin, 7)).toMatch(
      /^[0-9A-Z]{4}-[0-9A-Z]{4}$/,
    );
    await expect(createInviteFor(db, admin, 0)).rejects.toThrow();
    await expect(createInviteFor(db, admin, 366)).rejects.toThrow();
    await expect(createInviteFor(db, admin, 1.5)).rejects.toThrow();
  });
});
