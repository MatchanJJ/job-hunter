import { randomBytes } from 'node:crypto';
import { decryptSecret, type testLlmKey } from '@jh/core';
import { llmKeys, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { saveLlmKeyFor } from '../src/lib/keys';

const keyring = new Map([[1, randomBytes(32)]]);
const KEY = 'gsk_test_SECRETKEY1234';

async function setup(result: Awaited<ReturnType<typeof testLlmKey>>) {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 's', email: 'a@example.com', name: 'A' })
    .returning({ id: users.id });
  const testKey = async () => result;
  return { db, userId: u!.id, deps: { db, keyring, testKey } };
}
const input = { provider: 'groq', apiKey: KEY, priority: 1 } as const;

describe('saveLlmKeyFor', () => {
  it('invalid key not stored', async () => {
    const { db, userId, deps } = await setup({ ok: false, reason: 'invalid' });
    expect(await saveLlmKeyFor(deps, userId, input)).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(await db.select().from(llmKeys)).toHaveLength(0);
  });

  it('rate_limited key stored with status ok', async () => {
    const { db, userId, deps } = await setup({
      ok: false,
      reason: 'rate_limited',
    });
    expect(await saveLlmKeyFor(deps, userId, input)).toEqual({
      ok: true,
      last4: '1234',
      rateLimited: true,
    });
    const [row] = await db
      .select()
      .from(llmKeys)
      .where(eq(llmKeys.userId, userId));
    expect(row).toMatchObject({ status: 'ok', priority: 1, provider: 'groq' });
  });

  it('ok key reports rateLimited false', async () => {
    const { userId, deps } = await setup({ ok: true });
    expect(await saveLlmKeyFor(deps, userId, input)).toMatchObject({
      ok: true,
      rateLimited: false,
    });
  });

  it('stored ciphertext is not the key', async () => {
    const { db, userId, deps } = await setup({ ok: true });
    await saveLlmKeyFor(deps, userId, input);
    const [row] = await db.select().from(llmKeys);
    expect(row!.keyEnc).not.toContain(KEY);
    expect(decryptSecret(row!.keyEnc, row!.keyVersion, keyring)).toBe(KEY);
  });

  it('return value never contains the key', async () => {
    const { userId, deps } = await setup({ ok: true });
    const r = await saveLlmKeyFor(deps, userId, input);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
});
