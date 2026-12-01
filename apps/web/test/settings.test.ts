import { randomBytes } from 'node:crypto';
import { encryptSecret } from '@jh/core';
import {
  getSettingsView,
  googleConnections,
  jobs,
  llmKeys,
  profiles,
  runs,
  telegramLinks,
  userJobs,
  users,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { deleteAccountFor, removeLlmKeyFor } from '../src/lib/settings';

const keyring = new Map([[1, randomBytes(32)]]);
const GROQ = 'gsk_test_PLAINGROQ1234';
const GEMINI = 'gem_test_PLAINGEMINI9876';
const REFRESH = 'test-refresh-PLAINTOKEN';

async function setup(keys: ('groq' | 'gemini')[] = ['groq']) {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 's', email: 'ana@example.com', name: 'Ana' })
    .returning({ id: users.id });
  const userId = u!.id;
  const plain = { groq: GROQ, gemini: GEMINI };
  for (const [i, provider] of keys.entries()) {
    const enc = encryptSecret(plain[provider], keyring);
    await db.insert(llmKeys).values({
      userId,
      provider,
      priority: i + 1,
      keyEnc: enc.ciphertext,
      keyVersion: enc.keyVersion,
      last4: plain[provider].slice(-4),
      model: 'm',
    });
  }
  const rt = encryptSecret(REFRESH, keyring);
  await db.insert(googleConnections).values({
    userId,
    refreshTokenEnc: rt.ciphertext,
    keyVersion: rt.keyVersion,
    scopes: 's',
    sheetId: 'sheet-1',
    sheetUrl: 'https://sheet/1',
  });
  await db.insert(profiles).values({
    userId,
    profileText: 'I build things. '.repeat(10),
    keywords: ['react', 'node', 'qa'],
  });
  await db
    .insert(telegramLinks)
    .values({ userId, chatId: 11, tgUserId: 22, username: 'ana' });
  await db.insert(jobs).values({ id: 'ojph_1', url: 'https://x', title: 't' });
  await db.insert(userJobs).values({ userId, jobId: 'ojph_1' });
  return { db, userId };
}

const keysOf = async (db: Awaited<ReturnType<typeof freshDb>>) =>
  (
    await db
      .select({ provider: llmKeys.provider, priority: llmKeys.priority })
      .from(llmKeys)
  ).sort((a, b) => a.priority - b.priority);

function fakeFetch(res: () => Promise<Response>) {
  const calls: { url: string; body: string; signal?: AbortSignal | null }[] =
    [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: String(init?.body),
      signal: init?.signal,
    });
    return res();
  }) as typeof fetch;
  return { calls, fetchFn };
}

/** Every object key and string value anywhere in `v`. */
function walk(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      walk(x, out);
    }
  return out;
}

describe('removeLlmKeyFor', () => {
  it('cannot remove only key', async () => {
    const { db, userId } = await setup(['groq']);
    expect(await removeLlmKeyFor(db, userId, 1)).toEqual({
      ok: false,
      error: 'only_key',
    });
    expect(await keysOf(db)).toEqual([{ provider: 'groq', priority: 1 }]);
  });

  it('removing priority 1 promotes the backup', async () => {
    const { db, userId } = await setup(['groq', 'gemini']);
    expect(await removeLlmKeyFor(db, userId, 1)).toEqual({ ok: true });
    expect(await keysOf(db)).toEqual([{ provider: 'gemini', priority: 1 }]);
  });

  it('removing the backup keeps priority 1', async () => {
    const { db, userId } = await setup(['groq', 'gemini']);
    expect(await removeLlmKeyFor(db, userId, 2)).toEqual({ ok: true });
    expect(await keysOf(db)).toEqual([{ provider: 'groq', priority: 1 }]);
  });

  it('rejects a bad priority', async () => {
    const { db, userId } = await setup(['groq', 'gemini']);
    expect(await removeLlmKeyFor(db, userId, 3)).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(await keysOf(db)).toHaveLength(2);
  });
});

describe('getSettingsView', () => {
  it('settings view never includes key_enc or refresh token', async () => {
    const { db, userId } = await setup(['groq', 'gemini']);
    const view = await getSettingsView(db, userId);
    const all = walk(view);
    const stored = await db.select().from(llmKeys);
    const [conn] = await db.select().from(googleConnections);
    for (const s of all) {
      expect(s).not.toMatch(/_enc|Enc$/);
      for (const secret of [
        GROQ,
        GEMINI,
        REFRESH,
        conn!.refreshTokenEnc,
        ...stored.map((k) => k.keyEnc),
      ])
        expect(s).not.toContain(secret);
    }
    expect(view.keys).toEqual([
      { provider: 'groq', priority: 1, last4: '1234', status: 'ok' },
      { provider: 'gemini', priority: 2, last4: '9876', status: 'ok' },
    ]);
    expect(view.google).toEqual({ status: 'ok', sheetUrl: 'https://sheet/1' });
    expect(view.telegram).toEqual({ status: 'active', username: 'ana' });
    expect(view.alertsPaused).toBe(false);
    expect(view.keywords).toEqual([
      { keyword: 'react', frequency: 'daily' },
      { keyword: 'node', frequency: 'daily' },
      { keyword: 'qa', frequency: 'daily' },
    ]);
  });

  it('hides the sheet link once the sheet is gone', async () => {
    const { db, userId } = await setup();
    await db
      .update(googleConnections)
      .set({ sheetId: null, status: 'expired' });
    expect((await getSettingsView(db, userId)).google).toEqual({
      status: 'expired',
      sheetUrl: null,
    });
  });
});

describe('deleteAccountFor', () => {
  it('delete revokes and cascades', async () => {
    const { db, userId } = await setup();
    const { calls, fetchFn } = fakeFetch(
      async () => new Response('', { status: 200 }),
    );
    expect(
      await deleteAccountFor({ db, keyring, fetchFn }, userId, 'DELETE'),
    ).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://oauth2.googleapis.com/revoke');
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal); // 5 s timeout
    expect(new URLSearchParams(calls[0]!.body).get('token')).toBe(REFRESH);
    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(userJobs)).toHaveLength(0);
    expect(await db.select().from(llmKeys)).toHaveLength(0);
    expect(await db.select().from(jobs)).toHaveLength(1);
    const audit = await db
      .select()
      .from(runs)
      .where(eq(runs.stage, 'account_delete'));
    expect(audit).toHaveLength(1);
    expect(audit[0]!.ok).toBe(true);
    const text = JSON.stringify(audit[0]);
    expect(text).not.toContain(userId);
    expect(text).not.toContain('ana@example.com');
  });

  it('a failed revoke still deletes the account', async () => {
    const { db, userId } = await setup();
    const { fetchFn } = fakeFetch(async () => {
      throw new TypeError('network down');
    });
    expect(
      await deleteAccountFor({ db, keyring, fetchFn }, userId, 'DELETE'),
    ).toEqual({ ok: true });
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('delete requires typed DELETE', async () => {
    const { db, userId } = await setup();
    const { calls, fetchFn } = fakeFetch(
      async () => new Response('', { status: 200 }),
    );
    for (const bad of ['delete', '', 'DELETE ', undefined])
      expect(
        await deleteAccountFor({ db, keyring, fetchFn }, userId, bad),
      ).toEqual({ ok: false, error: 'confirm' });
    expect(calls).toHaveLength(0);
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(runs)).toHaveLength(0);
  });
});
