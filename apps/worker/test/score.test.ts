import { randomBytes } from 'node:crypto';
import { createLogger, encryptSecret, LlmError, parseKeyring } from '@jh/core';
import {
  jobs,
  llmKeys,
  profiles,
  telegramLinks,
  userJobs,
  users,
  type Db,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { runDaily } from '../src/jobs/daily';
import { runExpire } from '../src/jobs/expire';
import { runScore } from '../src/jobs/score';
import { createNotifier } from '../src/lib/notify';

const log = createLogger({ level: 'silent' });
const ring = () =>
  parseKeyring(JSON.stringify({ 1: randomBytes(32).toString('base64') }));
const keyring = ring();

type KeySeed = {
  provider: 'groq' | 'gemini';
  plain: string;
  ring?: Map<number, Buffer>;
};

async function seedJobs(db: Db, n: number) {
  await db.insert(jobs).values(
    Array.from({ length: n }, (_, i) => ({
      id: `j${String(i).padStart(3, '0')}`,
      url: `https://x.test/${i}`,
      title: `React dev ${i}`,
      pageText: 'page',
      detailStatus: 'done' as const,
      foundAt: new Date(Date.now() - i * 1000),
    })),
  );
}

async function seedUser(db: Db, n: number, keys: KeySeed[], chat = false) {
  const [u] = await db
    .insert(users)
    .values({
      googleSub: `g${n}`,
      email: `u${n}@x.test`,
      name: `U${n}`,
      onboardedAt: new Date(),
    })
    .returning({ id: users.id });
  const id = u!.id;
  await db
    .insert(profiles)
    .values({ userId: id, profileText: 'p'.repeat(30), keywords: ['react'] });
  for (const [i, k] of keys.entries()) {
    const enc = encryptSecret(k.plain, k.ring ?? keyring);
    await db.insert(llmKeys).values({
      userId: id,
      provider: k.provider,
      priority: i + 1,
      keyEnc: enc.ciphertext,
      keyVersion: enc.keyVersion,
      last4: k.plain.slice(-4),
      model: 'm',
    });
  }
  if (chat)
    await db
      .insert(telegramLinks)
      .values({ userId: id, chatId: 100 + n, tgUserId: 200 + n });
  return id;
}

type Call = { apiKey: string; at: number; ids: string[] };
function fakeLlm(
  clock: { t: number },
  handler?: (c: Call) => unknown[] | Promise<unknown[]>,
) {
  const calls: Call[] = [];
  const scoreBatch = async (
    _p: string,
    apiKey: string,
    _m: string,
    prompt: string,
  ) => {
    const ids = [...prompt.matchAll(/^job_id: (\S+)$/gm)].map((m) => m[1]!);
    const c = { apiKey, at: clock.t, ids };
    calls.push(c);
    return (
      (await handler?.(c)) ??
      ids.map((job_id) => ({ job_id, score: 80, fit: 'strong', reasons: 'ok' }))
    );
  };
  return { calls, scoreBatch: scoreBatch as never };
}

function deps(
  db: Db,
  llm: { scoreBatch: never },
  clock = { t: 1_000_000 },
  extra = {},
) {
  return {
    db,
    keyring,
    log,
    llm,
    appUrl: 'https://app.test',
    notifier: {
      notify: vi.fn(async () => true),
      notifyAdmins: vi.fn(async () => {}),
    },
    now: () => clock.t,
    sleep: async (ms: number) => {
      clock.t += ms;
    },
    ...extra,
  };
}

const statuses = async (db: Db, userId: string) =>
  db.select().from(userJobs).where(eq(userJobs.userId, userId));
const G = (plain: string): KeySeed => ({ provider: 'groq', plain });
const M = (plain: string): KeySeed => ({ provider: 'gemini', plain });

describe('runScore', () => {
  it('batches of 6, cap 60', async () => {
    const db = await freshDb();
    await seedJobs(db, 70);
    const uid = await seedUser(db, 1, [G('key-a')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock);
    const r = await runScore(deps(db, llm, clock));
    expect(llm.calls).toHaveLength(10);
    expect(llm.calls.map((c) => c.ids.length)).toEqual([
      6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
    ]);
    expect(r).toEqual({
      users: 1,
      scored: 60,
      failed: 0,
      tooLarge: 0,
      decryptFailed: 0,
    });
    expect(
      (await statuses(db, uid)).filter((x) => x.status === 'scored'),
    ).toHaveLength(60);
  });

  it('fallback key used when primary rate-limited', async () => {
    const db = await freshDb();
    await seedJobs(db, 3);
    const uid = await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, (c) => {
      if (c.apiKey === 'key-a') throw new LlmError('rate_limited', 'x');
      return undefined as never;
    });
    const d = deps(db, llm, clock);
    const r = await runScore(d);
    expect(llm.calls.map((c) => c.apiKey)).toEqual(['key-a', 'key-b']);
    expect(r.scored).toBe(3);
    const [k] = await db
      .select()
      .from(llmKeys)
      .where(and(eq(llmKeys.userId, uid), eq(llmKeys.priority, 1)));
    expect(k!.status).toBe('rate_limited');
    expect(d.notifier.notify).toHaveBeenCalledWith(
      uid,
      'llm_key',
      'Your Groq key hit its daily limit. Unscored jobs will retry tomorrow.',
    );
  });

  it('stores the error message on the key when marking it', async () => {
    const db = await freshDb();
    await seedJobs(db, 1);
    const uid = await seedUser(db, 1, [G('key-a')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new LlmError('rate_limited', 'groq returned HTTP 429');
    });
    await runScore(deps(db, llm, clock));
    const [k] = await db.select().from(llmKeys).where(eq(llmKeys.userId, uid));
    expect(k).toMatchObject({
      status: 'rate_limited',
      lastError: 'groq returned HTTP 429',
    });
  });

  it('short 429 is retried once on the same key after the longer of retry-after and spacing', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const uid = await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const clock = { t: 0 };
    let first = true;
    const llm = fakeLlm(clock, () => {
      if (first) {
        first = false;
        throw new LlmError('rate_limited', 'groq returned HTTP 429', {
          retryAfterMs: 50_000,
        });
      }
      return undefined as never;
    });
    const d = deps(db, llm, clock);
    const r = await runScore(d);
    expect(llm.calls.map((c) => c.apiKey)).toEqual(['key-a', 'key-a']);
    expect(llm.calls[1]!.at - llm.calls[0]!.at).toBe(50_000);
    expect(r.scored).toBe(2);
    const [k] = await db.select().from(llmKeys).where(eq(llmKeys.userId, uid));
    expect(k!.status).toBe('ok');
    expect(d.notifier.notify).not.toHaveBeenCalled();
  });

  it('429 twice -> key marked rate_limited with last_error, fallback used', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const uid = await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, (c) => {
      if (c.apiKey === 'key-a')
        throw new LlmError('rate_limited', 'groq returned HTTP 429', {
          retryAfterMs: 20_000,
        });
      return undefined as never;
    });
    const d = deps(db, llm, clock);
    const r = await runScore(d);
    expect(llm.calls.map((c) => c.apiKey)).toEqual(['key-a', 'key-a', 'key-b']);
    expect(r.scored).toBe(2);
    const [k] = await db
      .select()
      .from(llmKeys)
      .where(and(eq(llmKeys.userId, uid), eq(llmKeys.priority, 1)));
    expect(k).toMatchObject({
      status: 'rate_limited',
      lastError: 'groq returned HTTP 429',
    });
    expect(d.notifier.notify).toHaveBeenCalledTimes(1);
  });

  it('413 is counted as tooLarge, warned, falls back, and does not mark the key or notify', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const uid = await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const warn = vi.spyOn(log, 'warn');
    const clock = { t: 0 };
    const llm = fakeLlm(clock, (c) => {
      if (c.apiKey === 'key-a')
        throw new LlmError('bad_output', 'groq returned HTTP 413', {
          status: 413,
        });
      return undefined as never;
    });
    const d = deps(db, llm, clock);
    const r = await runScore(d);
    expect(llm.calls.map((c) => c.apiKey)).toEqual(['key-a', 'key-b']);
    expect(r).toMatchObject({ scored: 2, tooLarge: 1 });
    const [k] = await db
      .select()
      .from(llmKeys)
      .where(and(eq(llmKeys.userId, uid), eq(llmKeys.priority, 1)));
    expect(k!.status).toBe('ok');
    expect(d.notifier.notify).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      { keyId: k!.id, status: 413 },
      'request too large for key',
    );
  });

  it('invalid key -> status invalid and one notice per day', async () => {
    const db = await freshDb();
    await seedJobs(db, 3);
    const uid = await seedUser(db, 1, [G('key-a')], true);
    const send = vi.fn(async () => {});
    const notifier = createNotifier(db, send, () => new Date(), log);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new LlmError('invalid', 'x');
    });
    const d = { ...deps(db, llm, clock), notifier };
    await runScore(d);
    const [k] = await db.select().from(llmKeys).where(eq(llmKeys.userId, uid));
    expect(k!.status).toBe('invalid');
    await db
      .update(llmKeys)
      .set({ status: 'ok' })
      .where(eq(llmKeys.userId, uid));
    await runScore(d);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      101,
      '⚠️ Your Groq key stopped working, so scoring is paused. Replace it: https://app.test/settings',
    );
  });

  it('escapes APP_URL in the key notice', async () => {
    const db = await freshDb();
    await seedJobs(db, 3);
    await seedUser(db, 1, [G('key-a')], true);
    const send = vi.fn<(chat: number, text: string) => Promise<void>>(
      async () => {},
    );
    const notifier = createNotifier(db, send, () => new Date(), log);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new LlmError('invalid', 'x');
    });
    await runScore({
      ...deps(db, llm, clock),
      notifier,
      appUrl: 'https://app.test/?a=1&b=2',
    });
    expect(send.mock.calls[0]![1]).toContain(
      'https://app.test/?a=1&amp;b=2/settings',
    );
  });

  it('ignores foreign and invalid entries', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const uid = await seedUser(db, 1, [G('key-a')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => [
      { job_id: 'j000', score: 90, fit: 'strong', reasons: 'ok' },
      { job_id: 'j001', score: 'bad', fit: 'strong', reasons: 'ok' },
      { job_id: 'foreign', score: 90, fit: 'strong', reasons: 'ok' },
    ]);
    const r = await runScore(deps(db, llm, clock));
    const rows = Object.fromEntries(
      (await statuses(db, uid)).map((x) => [x.jobId, x]),
    );
    expect(rows.j000).toMatchObject({
      status: 'scored',
      score: 90,
      scoreAttempts: 0,
    });
    expect(rows.j001).toMatchObject({ status: 'pending', scoreAttempts: 1 });
    expect(rows.foreign).toBeUndefined();
    expect(r).toMatchObject({ scored: 1, failed: 1 });
  });

  it('all keys fail -> attempts +1 for whole batch', async () => {
    const db = await freshDb();
    await seedJobs(db, 3);
    const uid = await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new LlmError('bad_output', 'x');
    });
    const r = await runScore(deps(db, llm, clock));
    expect(llm.calls).toHaveLength(2);
    expect((await statuses(db, uid)).map((x) => x.scoreAttempts)).toEqual([
      1, 1, 1,
    ]);
    expect(r).toMatchObject({ scored: 0, failed: 3 });
    const keys = await db.select().from(llmKeys).where(eq(llmKeys.userId, uid));
    expect(keys.every((k) => k.status === 'ok')).toBe(true);
  });

  it('dead key is skipped for later batches; unattempted batches stay untouched', async () => {
    const db = await freshDb();
    await seedJobs(db, 12);
    const uid = await seedUser(db, 1, [G('key-a')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new LlmError('rate_limited', 'x');
    });
    await runScore(deps(db, llm, clock));
    expect(llm.calls).toHaveLength(1);
    const attempts = (await statuses(db, uid))
      .map((x) => x.scoreAttempts)
      .sort();
    expect(attempts).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  });

  it('user deleted mid-run is skipped', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const ids: string[] = [];
    for (let i = 1; i <= 3; i++)
      ids.push(await seedUser(db, i, [G(`key-${i}`)]));
    const [first, second, third] = ids.sort() as [string, string, string];
    const warn = vi.spyOn(log, 'warn');
    const clock = { t: 0 };
    let deleted = false;
    const llm = fakeLlm(clock, async () => {
      if (!deleted) {
        deleted = true;
        await db.delete(users).where(eq(users.id, second));
      }
      return undefined as never;
    });
    const r = await runScore(deps(db, llm, clock, { concurrency: 1 }));
    expect(r.users).toBe(3);
    expect(warn).toHaveBeenCalledWith('user deleted mid-run, skipped');
    for (const id of [first, third]) {
      const rows = await statuses(db, id);
      expect(rows).toHaveLength(2);
      expect(rows.every((x) => x.status === 'scored')).toBe(true);
    }
  });

  it('per-user errors are logged without ids or message text', async () => {
    const db = await freshDb();
    await seedJobs(db, 1);
    await seedUser(db, 1, [G('key-a')]);
    const error = vi.spyOn(log, 'error');
    const clock = { t: 0 };
    const llm = fakeLlm(clock, () => {
      throw new Error(
        'Failed query: params 123e4567-e89b-12d3-a456-426614174000 j000 secret reasons',
      );
    });
    await runScore(deps(db, llm, clock));
    expect(error).toHaveBeenCalled();
    expect(JSON.stringify(error.mock.calls)).not.toMatch(
      /123e4567|j000|secret reasons/,
    );
  });

  it('a failing user does not stop the others', async () => {
    const db = await freshDb();
    await seedJobs(db, 1);
    await seedUser(db, 1, [G('key-a')]);
    const b = await seedUser(db, 2, [G('key-b')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, (c) => {
      if (c.apiKey === 'key-a') throw new Error('boom');
      return undefined as never;
    });
    const r = await runScore(deps(db, llm, clock, { concurrency: 1 }));
    expect(r.scored).toBe(1);
    expect((await statuses(db, b))[0]!.status).toBe('scored');
  });

  it('keeps 45 s between requests on the same key, not on fallback', async () => {
    const db = await freshDb();
    await seedJobs(db, 12);
    await seedUser(db, 1, [G('key-a'), M('key-b')]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, (c) => {
      clock.t += 1000; // request takes 1 s
      if (c.apiKey === 'key-a' && c.ids[0] === 'j000')
        throw new LlmError('network', 'x');
      return undefined as never;
    });
    await runScore(deps(db, llm, clock));
    // batch 1: key-a fails, key-b immediately; batch 2: key-a again.
    const [a1, b1, a2, b2] = llm.calls;
    expect([a1!.apiKey, b1!.apiKey, a2!.apiKey, b2?.apiKey]).toEqual([
      'key-a',
      'key-b',
      'key-a',
      undefined,
    ]);
    expect(b1!.at).toBe(a1!.at + 1000);
    expect(a2!.at - (a1!.at + 1000)).toBeGreaterThanOrEqual(45_000);
  });

  it('runs at most `concurrency` users at once', async () => {
    const db = await freshDb();
    await seedJobs(db, 1);
    for (let i = 1; i <= 7; i++) await seedUser(db, i, [G(`key-${i}`)]);
    let inFlight = 0;
    let max = 0;
    // A gate instead of a fixed sleep: calls wait until 5 are in flight, then hold a moment so an
    // over-eager runner would push past 5. DB latency no longer decides the result. The 2 s
    // fallback keeps a runner that never reaches 5 from hanging (max < 5 then fails the test).
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const fallback = setTimeout(() => open(), 2000);
    const clock = { t: 0 };
    const llm = fakeLlm(clock, async () => {
      max = Math.max(max, ++inFlight);
      if (inFlight === 5) setTimeout(() => open(), 50);
      await gate;
      inFlight--;
      return undefined as never;
    });
    const r = await runScore(deps(db, llm, clock, { concurrency: 5 }));
    clearTimeout(fallback);
    expect(r.scored).toBe(7);
    expect(max).toBe(5);
  });

  it('decrypt failure leaves the key unchanged, falls back and alerts admins once', async () => {
    const db = await freshDb();
    await seedJobs(db, 12);
    const uid = await seedUser(db, 1, [
      { ...G('key-a'), ring: ring() },
      M('key-b'),
    ]);
    const clock = { t: 0 };
    const llm = fakeLlm(clock);
    const d = deps(db, llm, clock);
    const r = await runScore(d);
    expect(llm.calls.every((c) => c.apiKey === 'key-b')).toBe(true);
    expect(r).toMatchObject({ scored: 12, decryptFailed: 1 });
    const [k] = await db
      .select()
      .from(llmKeys)
      .where(and(eq(llmKeys.userId, uid), eq(llmKeys.priority, 1)));
    expect(k).toMatchObject({ status: 'ok', lastError: null });
    expect(d.notifier.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(d.notifier.notifyAdmins).toHaveBeenCalledWith(
      '🚨 score: 1 stored keys could not be decrypted — check ENCRYPTION_KEYS on the worker',
    );
  });
});

describe('runExpire', () => {
  it('expire marks rows older than 10 days', async () => {
    const db = await freshDb();
    await seedJobs(db, 2);
    const uid = await seedUser(db, 1, [G('key-a')]);
    await db.insert(userJobs).values([
      { userId: uid, jobId: 'j000' },
      { userId: uid, jobId: 'j001' },
    ]);
    await db
      .update(jobs)
      .set({ foundAt: new Date(Date.now() - 11 * 86_400_000) })
      .where(eq(jobs.id, 'j001'));
    expect(await runExpire({ db, now: () => Date.now() })).toEqual({
      expired: 1,
    });
  });
});

describe('runDaily', () => {
  it('continues to score when collect throws', async () => {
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
        collect: stage('collect', true),
        score: stage('score'),
        alert: stage('alert'),
      },
      log,
    );
    expect(order).toEqual(['expire', 'collect', 'score', 'alert']);
    expect(r).toEqual({
      expire: 'ok',
      collect: 'failed',
      score: 'ok',
      alert: 'ok',
    });
  });
});
