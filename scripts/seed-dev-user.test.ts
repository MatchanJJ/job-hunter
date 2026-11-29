import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { decryptSecret } from '@jh/core';
import { llmKeys, profiles, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { askHidden, seedKeys, seedUser } from './seed-dev-user';

const base = {
  email: 'a@example.com',
  name: 'A',
  profileText: 'x'.repeat(30),
  keywords: ['React', 'next.js'],
};

describe('seedUser', () => {
  it('creates an onboarded user and profile', async () => {
    const db = await freshDb();
    const r = await seedUser(db, base);
    const [u] = await db.select().from(users).where(eq(users.id, r.userId));
    expect(u).toMatchObject({
      googleSub: 'seed:a@example.com',
      status: 'active',
    });
    expect(u!.onboardedAt).not.toBeNull();
    const [p] = await db.select().from(profiles);
    expect(p!.keywords).toEqual(['react', 'next.js']);
  });

  it('re-run updates without duplicating', async () => {
    const db = await freshDb();
    await seedUser(db, base);
    await seedUser(db, {
      ...base,
      keywords: ['python'],
      profileText: 'y'.repeat(25),
    });
    expect(await db.select().from(users)).toHaveLength(1);
    const ps = await db.select().from(profiles);
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({
      keywords: ['python'],
      profileText: 'y'.repeat(25),
    });
  });

  it('treats a different casing of the email as the same user', async () => {
    const db = await freshDb();
    await seedUser(db, base);
    await seedUser(db, { ...base, email: '  A@Example.COM ' });
    const us = await db.select().from(users);
    expect(us).toHaveLength(1);
    expect(us[0]).toMatchObject({
      googleSub: 'seed:a@example.com',
      email: 'a@example.com',
    });
  });

  it('rejects 6 keywords', async () => {
    const db = await freshDb();
    await expect(
      seedUser(db, { ...base, keywords: ['a', 'b', 'c', 'd', 'e', 'f'] }),
    ).rejects.toThrow(/keywords/);
    expect(await db.select().from(users)).toHaveLength(0);
  });
});

describe('seedUser exclude terms', () => {
  it('normalizes, dedupes and keeps terms when the flag is omitted', async () => {
    const db = await freshDb();
    await seedUser(db, {
      ...base,
      excludeTerms: [' Senior ', 'senior', '', 'PHP'],
    });
    expect((await db.select().from(profiles))[0]!.excludeTerms).toEqual([
      'senior',
      'php',
    ]);
    await seedUser(db, base);
    expect((await db.select().from(profiles))[0]!.excludeTerms).toEqual([
      'senior',
      'php',
    ]);
  });

  it('rejects 21 terms before touching the db', async () => {
    const db = await freshDb();
    const excludeTerms = Array.from({ length: 21 }, (_, i) => `t${i}`);
    await expect(seedUser(db, { ...base, excludeTerms })).rejects.toThrow(
      /exclude/,
    );
    expect(await db.select().from(users)).toHaveLength(0);
  });
});

describe('seedKeys', () => {
  const keyring = new Map([[1, randomBytes(32)]]);
  const ok = vi.fn(() => Promise.resolve({ ok: true as const }));
  const setup = async () => {
    const db = await freshDb();
    const { userId } = await seedUser(db, base);
    return { db, userId };
  };

  it('stores groq at p1 and gemini at p2, encrypted', async () => {
    const { db, userId } = await setup();
    const r = await seedKeys(
      db,
      userId,
      { groq: 'gsk_secret_1234', gemini: 'AIza_secret_5678' },
      keyring,
      ok,
    );
    expect(r).toEqual({
      groq: { outcome: 'stored', last4: '1234' },
      gemini: { outcome: 'stored', last4: '5678' },
    });
    expect(JSON.stringify(r)).not.toContain('secret');
    const rows = await db.select().from(llmKeys).orderBy(llmKeys.priority);
    expect(
      rows.map((k) => [k.provider, k.priority, k.last4, k.status]),
    ).toEqual([
      ['groq', 1, '1234', 'ok'],
      ['gemini', 2, '5678', 'ok'],
    ]);
    expect(rows[0]!.keyEnc).not.toContain('gsk_secret');
    expect(decryptSecret(rows[0]!.keyEnc, rows[0]!.keyVersion, keyring)).toBe(
      'gsk_secret_1234',
    );
  });

  it('skips invalid keys and stores rate_limited as ok', async () => {
    const { db, userId } = await setup();
    const testKey = vi.fn((p: string) =>
      Promise.resolve(
        p === 'groq'
          ? { ok: false as const, reason: 'invalid' as const }
          : { ok: false as const, reason: 'rate_limited' as const },
      ),
    );
    const r = await seedKeys(
      db,
      userId,
      { groq: 'bad-key-0000', gemini: 'slow-key-1111' },
      keyring,
      testKey,
    );
    expect(r.groq).toEqual({ outcome: 'rejected', reason: 'invalid' });
    expect(r.gemini).toEqual({ outcome: 'stored', last4: '1111' });
    const rows = await db.select().from(llmKeys);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'gemini', status: 'ok' });
  });

  it('reports a network failure and a blank key', async () => {
    const { db, userId } = await setup();
    const r = await seedKeys(db, userId, { groq: 'k-net-0000' }, keyring, () =>
      Promise.resolve({ ok: false, reason: 'network' }),
    );
    expect(r.groq).toEqual({ outcome: 'rejected', reason: 'network' });
    expect(r.gemini).toEqual({ outcome: 'skipped' });
    expect(await db.select().from(llmKeys)).toHaveLength(0);
  });

  it('replaces the existing row on re-run', async () => {
    const { db, userId } = await setup();
    await seedKeys(db, userId, { groq: 'old-key-1111' }, keyring, ok);
    await seedKeys(db, userId, { groq: 'new-key-2222' }, keyring, ok);
    const rows = await db.select().from(llmKeys);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'groq', last4: '2222' });
  });
});

describe('askHidden', () => {
  it('returns null on Ctrl+C without echoing the typed text', async () => {
    const input = new PassThrough();
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const p = askHidden(input, ['k1: ', 'k2: ']);
    input.write('secret-typed');
    input.write('\x03');
    expect(await p).toBeNull();
    const printed = write.mock.calls.map((x) => String(x[0])).join('');
    write.mockRestore();
    expect(printed).not.toContain('secret');
  });

  it('returns trimmed answers', async () => {
    const input = new PassThrough();
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const p = askHidden(input, ['k1: ', 'k2: ']);
    input.write(' a \r');
    await new Promise((r) => setImmediate(r));
    input.write('\r');
    expect(await p).toEqual(['a', '']);
    write.mockRestore();
  });
});
