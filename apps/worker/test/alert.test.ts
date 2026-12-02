import { createLogger } from '@jh/core';
import {
  jobs,
  markAlerted,
  profiles,
  telegramLinks,
  userJobs,
  users,
  type Db,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { and, eq } from 'drizzle-orm';
import { GrammyError } from 'grammy';
import { describe, expect, it } from 'vitest';
import { runAlert } from '../src/jobs/alert';
import { runDaily } from '../src/jobs/daily';

const log = createLogger({ level: 'silent' });

async function seedUser(
  db: Db,
  n: number,
  opts: { minScore?: number; paused?: boolean; chat?: boolean } = {},
) {
  const [u] = await db
    .insert(users)
    .values({ googleSub: `g${n}`, email: `u${n}@x.test`, name: `U${n}` })
    .returning({ id: users.id });
  const id = u!.id;
  await db.insert(profiles).values({
    userId: id,
    profileText: 'p'.repeat(30),
    keywords: ['react'],
    minScore: opts.minScore ?? 75,
    alertsPaused: opts.paused ?? false,
  });
  if (opts.chat !== false)
    await db
      .insert(telegramLinks)
      .values({ userId: id, chatId: 100 + n, tgUserId: 200 + n });
  return id;
}

async function seedScored(
  db: Db,
  userId: string,
  jobId: string,
  score: number,
) {
  await db
    .insert(jobs)
    .values({ id: jobId, url: `https://x.test/${jobId}`, title: jobId })
    .onConflictDoNothing();
  await db.insert(userJobs).values({
    userId,
    jobId,
    status: 'scored',
    score,
    fit: 'strong',
    reasons: 'r',
    redFlags: '',
    scoredAt: new Date(),
  });
}

const statusOf = async (db: Db, userId: string, jobId: string) =>
  (
    await db
      .select()
      .from(userJobs)
      .where(and(eq(userJobs.userId, userId), eq(userJobs.jobId, jobId)))
  )[0]!;

function recorder(fail?: (chatId: number, n: number) => unknown) {
  const calls: { chatId: number; text: string; cb: string[] }[] = [];
  let n = 0;
  const send = async (
    chatId: number,
    text: string,
    kb: { inline_keyboard: { callback_data: string }[][] },
  ) => {
    n += 1;
    const e = fail?.(chatId, n);
    if (e) throw e;
    calls.push({
      chatId,
      text,
      cb: kb.inline_keyboard.flat().map((b) => b.callback_data),
    });
  };
  return { calls, send };
}

describe('runAlert', () => {
  it('sends only score >= min_score and not paused', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2, { paused: true });
    await seedScored(db, a, 'ojph_1', 90);
    await seedScored(db, a, 'ojph_2', 75);
    await seedScored(db, a, 'ojph_3', 74);
    await seedScored(db, b, 'ojph_4', 99);
    const r = recorder();
    const out = await runAlert({ db, send: r.send, log });
    expect(out).toEqual({ sent: 2, blocked: 0 });
    expect(r.calls.map((c) => c.chatId)).toEqual([101, 101]);
    expect(r.calls[0]!.cb).toEqual(['ap:1', 'sv:1', 'sk:1']);
    expect(r.calls[1]!.cb[0]).toBe('ap:2');
    const row = await statusOf(db, a, 'ojph_1');
    expect(row.status).toBe('alerted');
    expect(row.alertedAt).not.toBeNull();
    expect(row.syncedAt).toBeNull();
    expect((await statusOf(db, a, 'ojph_3')).status).toBe('scored');
    expect((await statusOf(db, b, 'ojph_4')).status).toBe('scored');
  });

  it('marks alerted after each successful send', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedScored(db, a, 'ojph_11', 95);
    await seedScored(db, a, 'ojph_12', 90);
    await seedScored(db, a, 'ojph_13', 85);
    const r = recorder((_c, n) => (n === 2 ? new Error('boom') : undefined));
    const out = await runAlert({ db, send: r.send, log });
    expect(out).toEqual({ sent: 2, blocked: 0 });
    expect((await statusOf(db, a, 'ojph_11')).status).toBe('alerted');
    expect((await statusOf(db, a, 'ojph_12')).status).toBe('scored');
    expect((await statusOf(db, a, 'ojph_13')).status).toBe('alerted');
  });

  it('blocked chat does not stop other users', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedScored(db, a, 'ojph_11', 95);
    await seedScored(db, a, 'ojph_12', 90);
    await seedScored(db, b, 'ojph_11', 80);
    const r = recorder((chatId) =>
      chatId === 101
        ? new GrammyError(
            'x',
            {
              ok: false,
              error_code: 403,
              description: 'Forbidden: bot was blocked by the user',
            },
            'sendMessage',
            {},
          )
        : undefined,
    );
    const out = await runAlert({ db, send: r.send, log });
    expect(out).toEqual({ sent: 1, blocked: 1 });
    const [la] = await db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, a));
    expect(la!.status).toBe('blocked');
    expect(r.calls.map((c) => c.chatId)).toEqual([102]);
    expect((await statusOf(db, a, 'ojph_12')).status).toBe('scored');
    expect((await statusOf(db, b, 'ojph_11')).status).toBe('alerted');
  });

  it('treats 400 chat not found as blocked', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedScored(db, a, 'ojph_11', 95);
    const r = recorder(
      () =>
        new GrammyError(
          'x',
          {
            ok: false,
            error_code: 400,
            description: 'Bad Request: chat not found',
          },
          'sendMessage',
          {},
        ),
    );
    expect(await runAlert({ db, send: r.send, log })).toEqual({
      sent: 0,
      blocked: 1,
    });
    const [l] = await db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, a));
    expect(l!.status).toBe('blocked');
  });

  it('blocked users are skipped next run', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedScored(db, a, 'ojph_11', 95);
    const blockedErr = () =>
      new GrammyError(
        'x',
        { ok: false, error_code: 403, description: 'Forbidden' },
        'sendMessage',
        {},
      );
    await runAlert({ db, send: recorder(blockedErr).send, log });
    const r = recorder();
    expect(await runAlert({ db, send: r.send, log })).toEqual({
      sent: 0,
      blocked: 0,
    });
    expect(r.calls).toHaveLength(0);
  });
});

describe('markAlerted', () => {
  it('does not flip a row that changed status meanwhile', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedScored(db, a, 'ojph_11', 95);
    await db
      .update(userJobs)
      .set({ status: 'skipped' })
      .where(eq(userJobs.userId, a));
    await markAlerted(db, a, 'ojph_11', new Date());
    const row = await statusOf(db, a, 'ojph_11');
    expect(row.status).toBe('skipped');
    expect(row.alertedAt).toBeNull();
  });
});

describe('runDaily alert stage', () => {
  it('runs alert after score and survives its failure', async () => {
    const order: string[] = [];
    const stage =
      (n: string, fail = false) =>
      async () => {
        order.push(n);
        if (fail) throw new Error('x');
      };
    const r = await runDaily(
      {
        expire: stage('expire'),
        collect: stage('collect'),
        score: stage('score'),
        alert: stage('alert', true),
      },
      log,
    );
    expect(order).toEqual(['expire', 'collect', 'score', 'alert']);
    expect(r.alert).toBe('failed');
  });
});

describe('first-run cap', () => {
  it("a user's first run sends only the top 5; the rest never alert but stay scored", async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1);
    for (let i = 0; i < 7; i++)
      await seedScored(db, u, `ojph_${100000 + i}`, 80 + i);
    const { calls, send } = recorder();
    expect(await runAlert({ db, send, log })).toMatchObject({ sent: 5 });
    expect(calls.map((c) => c.cb[0])).toEqual(
      [6, 5, 4, 3, 2].map((i) => `ap:${100000 + i}`),
    );
    for (const j of ['ojph_100000', 'ojph_100001']) {
      const r = await statusOf(db, u, j);
      expect(r.status).toBe('scored');
      expect(r.alertedAt).not.toBeNull();
    }
    const again = recorder();
    expect(await runAlert({ db, send: again.send, log })).toMatchObject({
      sent: 0,
    });
  });

  it('a user who was alerted before gets every match', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1);
    await seedScored(db, u, 'ojph_99999', 90);
    await markAlerted(db, u, 'ojph_99999', new Date());
    for (let i = 0; i < 7; i++)
      await seedScored(db, u, `ojph_${100000 + i}`, 80 + i);
    const { send } = recorder();
    expect(await runAlert({ db, send, log })).toMatchObject({ sent: 7 });
  });
});
