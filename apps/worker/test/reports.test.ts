import { randomBytes } from 'node:crypto';
import {
  createLogger,
  encryptSecret,
  LlmError,
  type suggestKeywords,
} from '@jh/core';
import {
  jobs,
  llmKeys,
  profiles,
  telegramLinks,
  userJobs,
  users,
  weeklyStats,
  type Db,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { GrammyError } from 'grammy';
import { describe, expect, it, vi } from 'vitest';
import { runDigest } from '../src/jobs/digest';
import { runWeekly } from '../src/jobs/weekly';

const log = createLogger({ level: 'silent' });
const NOW = new Date('2026-03-10T04:00:00Z'); // 12:00 PHT on 10 Mar
const PHT_DAY_START = Date.parse('2026-03-09T16:00:00Z');
const at = (ms: number) => new Date(ms);
const DAY = 86_400_000;

async function seedUser(
  db: Db,
  n: number,
  opts: { paused?: boolean; chat?: boolean; keywords?: string[] } = {},
) {
  const [u] = await db
    .insert(users)
    .values({
      googleSub: `g${n}`,
      email: `u${n}@x.test`,
      name: `U${n}`,
      onboardedAt: NOW,
    })
    .returning({ id: users.id });
  const id = u!.id;
  await db.insert(profiles).values({
    userId: id,
    profileText: 'p'.repeat(30),
    keywords: opts.keywords ?? ['react'],
    alertsPaused: opts.paused ?? false,
  });
  if (opts.chat !== false)
    await db
      .insert(telegramLinks)
      .values({ userId: id, chatId: 100 + n, tgUserId: 200 + n });
  return id;
}

async function seedRow(
  db: Db,
  userId: string,
  jobId: string,
  v: Partial<typeof userJobs.$inferInsert> & { hit?: string[] },
) {
  const { hit, ...row } = v;
  await db
    .insert(jobs)
    .values({
      id: jobId,
      url: `https://x.test/${jobId}`,
      title: `T-${jobId}`,
      keywordsHit: hit ?? [],
    })
    .onConflictDoNothing();
  await db.insert(userJobs).values({ userId, jobId, ...row });
}

describe('digest', () => {
  it('digest uses Manila day boundaries', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1);
    await seedRow(db, u, 'old', {
      status: 'scored',
      score: 99,
      scoredAt: at(PHT_DAY_START - 30 * 60_000), // 23:30 PHT yesterday
    });
    await seedRow(db, u, 'new', {
      status: 'scored',
      score: 80,
      scoredAt: at(PHT_DAY_START + 10 * 60_000), // 00:10 PHT today
    });
    const send = vi.fn<(c: number, t: string) => Promise<void>>(() =>
      Promise.resolve(),
    );
    expect(await runDigest({ db, send, log, now: () => NOW })).toEqual({
      users: 1,
      messages: 1,
    });
    const text = (send.mock.calls[0] as unknown as [number, string])[1];
    expect(text).toContain('T-new');
    expect(text).not.toContain('T-old');
    expect(send.mock.calls[0]![0]).toBe(101);
  });

  it('digest sends empty-day text', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const send = vi.fn(() => Promise.resolve());
    await runDigest({ db, send, log, now: () => NOW });
    expect((send.mock.calls[0] as unknown as [number, string])[1]).toContain(
      'No new matches today',
    );
  });

  it('digest skips paused and blocked users', async () => {
    const db = await freshDb();
    await seedUser(db, 1, { paused: true });
    const blocked = await seedUser(db, 2);
    await db
      .update(telegramLinks)
      .set({ status: 'blocked' })
      .where(eq(telegramLinks.userId, blocked));
    await seedUser(db, 3, { chat: false });
    const send = vi.fn(() => Promise.resolve());
    expect(await runDigest({ db, send, log, now: () => NOW })).toEqual({
      users: 0,
      messages: 0,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('a 403 marks the user blocked and the next user still gets the digest', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedUser(db, 2);
    const send = vi.fn((chatId: number) =>
      chatId === 101
        ? Promise.reject(
            new GrammyError(
              'x',
              { ok: false, error_code: 403, description: 'Forbidden: blocked' },
              'sendMessage',
              {},
            ),
          )
        : Promise.resolve(),
    );
    await runDigest({ db, send, log, now: () => NOW });
    expect(send.mock.calls.map((c) => c[0]).sort()).toEqual([101, 102]);
    const [l] = await db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, a));
    expect(l!.status).toBe('blocked');
  });
});

describe('weekly', () => {
  const keyring = new Map([[1, randomBytes(32)]]);
  async function addKey(
    db: Db,
    userId: string,
    priority: 1 | 2,
    provider: 'groq' | 'gemini',
    secret: string,
  ) {
    const { ciphertext, keyVersion } = encryptSecret(secret, keyring);
    await db.insert(llmKeys).values({
      userId,
      provider,
      priority,
      keyEnc: ciphertext,
      keyVersion,
      last4: secret.slice(-4),
      model: 'm',
    });
  }
  const sug = { add: ['go'], drop: [], why: 'because' };

  it('weekly sends without suggestions when LLM fails', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1);
    await addKey(db, u, 1, 'groq', 'gsk_secret_1111');
    const send = vi.fn(() => Promise.resolve());
    const fail = vi.fn<typeof suggestKeywords>(() =>
      Promise.reject(new LlmError('network', 'down')),
    );
    const r = await runWeekly({
      db,
      keyring,
      send,
      log,
      llm: { suggestKeywords: fail },
      now: () => NOW,
    });
    expect(r).toEqual({ users: 1 });
    const text = (send.mock.calls[0] as unknown as [number, string])[1];
    expect(text).toContain('Your week');
    expect(text).not.toContain('why:');
    const [k] = await db.select().from(llmKeys);
    expect(k!.status).toBe('ok'); // weekly never changes key status
  });

  it('weekly uses the fallback key when the first fails, and skips paused users', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1);
    await seedUser(db, 2, { paused: true });
    await addKey(db, u, 1, 'groq', 'gsk_secret_1111');
    await addKey(db, u, 2, 'gemini', 'AIza_secret_2222');
    const send = vi.fn(() => Promise.resolve());
    const llm = vi.fn<typeof suggestKeywords>((provider) =>
      provider === 'groq'
        ? Promise.reject(new LlmError('rate_limited', 'slow'))
        : Promise.resolve(sug),
    );
    const r = await runWeekly({
      db,
      keyring,
      send,
      log,
      llm: { suggestKeywords: llm },
      now: () => NOW,
    });
    expect(r).toEqual({ users: 1 });
    expect(llm.mock.calls.map((c) => c[0])).toEqual(['groq', 'gemini']);
    expect(llm.mock.calls[1]![1]).toBe('AIza_secret_2222');
    expect((send.mock.calls[0] as unknown as [number, string])[1]).toContain(
      'because',
    );
  });

  it('weekly per-keyword stats are correct for fixture rows', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { keywords: ['react', 'python', 'rust'] });
    const t = (d: number) => at(NOW.getTime() - d * DAY);
    await seedRow(db, u, 'j1', {
      status: 'applied',
      score: 90,
      createdAt: t(1),
      decidedAt: t(1),
      hit: ['react'],
    });
    await seedRow(db, u, 'j2', {
      status: 'saved',
      score: 80,
      createdAt: t(2),
      decidedAt: t(2),
      hit: ['react', 'python'],
    });
    await seedRow(db, u, 'j3', {
      status: 'skipped',
      score: 60,
      createdAt: t(3),
      decidedAt: t(3),
      hit: ['react'],
    });
    await seedRow(db, u, 'j4', {
      status: 'pending',
      createdAt: t(1),
      hit: ['python'],
    });
    await seedRow(db, u, 'j5', {
      status: 'applied',
      score: 95,
      createdAt: t(8),
      decidedAt: t(8),
      hit: ['react'],
    });
    expect(await weeklyStats(db, u, NOW)).toEqual({
      found: 4,
      strong: 2,
      applied: 1,
      saved: 1,
      skipped: 1,
      keywords: [
        { keyword: 'react', jobs: 3, strong: 2, avgScore: 77 },
        { keyword: 'python', jobs: 2, strong: 1, avgScore: 80 },
        { keyword: 'rust', jobs: 0, strong: 0, avgScore: 0 },
      ],
    });
  });
});
