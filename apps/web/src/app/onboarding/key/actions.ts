'use server';

import { testLlmKey } from '@jh/core';
import { getDb, getKeyring } from '@/lib/db';
import { saveLlmKeyFor, type SaveLlmKeyResult } from '@/lib/keys';
import { requireUser } from '@/lib/session';

export async function saveLlmKey(input: {
  provider: 'groq' | 'gemini';
  apiKey: string;
  priority: 1 | 2;
}): Promise<SaveLlmKeyResult> {
  const { uid } = await requireUser();
  return saveLlmKeyFor(
    { db: getDb(), keyring: getKeyring(), testKey: testLlmKey },
    uid,
    input,
  );
}
