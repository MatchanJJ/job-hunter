import {
  DEFAULT_MODELS,
  encryptSecret,
  last4,
  type testLlmKey,
} from '@jh/core';
import { upsertLlmKey, type Db } from '@jh/db';
import { z } from 'zod';

export const keyInput = z.object({
  provider: z.enum(['groq', 'gemini']),
  priority: z.union([z.literal(1), z.literal(2)]),
  apiKey: z.string().trim().min(1).max(500),
});

export type SaveLlmKeyResult =
  | { ok: true; last4: string; rateLimited: boolean }
  | { ok: false; error: 'invalid' | 'network' };

export type KeyDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  testKey: typeof testLlmKey;
};

/** Tests, encrypts and stores a key. Returns only last4, never the key. */
export async function saveLlmKeyFor(
  { db, keyring, testKey }: KeyDeps,
  userId: string,
  raw: unknown,
): Promise<SaveLlmKeyResult> {
  const parsed = keyInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { provider, priority, apiKey } = parsed.data;
  const t = await testKey(provider, apiKey);
  // rate_limited means valid but throttled: store it (FR-5)
  if (!t.ok && t.reason !== 'rate_limited')
    return { ok: false, error: t.reason };
  const { ciphertext, keyVersion } = encryptSecret(apiKey, keyring);
  await upsertLlmKey(db, userId, {
    provider,
    priority,
    keyEnc: ciphertext,
    keyVersion,
    last4: last4(apiKey),
    model: DEFAULT_MODELS[provider],
    status: 'ok',
  });
  return { ok: true, last4: last4(apiKey), rateLimited: !t.ok };
}
