import { and, asc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { keyStatus, llmKeys, profiles, users } from '../schema';
import type { Profile } from './profiles';

export type KeyStatus = (typeof keyStatus.enumValues)[number];
export type Provider = 'groq' | 'gemini';
export type ScoringKey = {
  id: string;
  provider: Provider;
  priority: 1 | 2;
  keyEnc: string;
  keyVersion: number;
  model: string;
  status: KeyStatus;
};

/** Active, onboarded users with a profile and at least one non-invalid key; keys by priority. */
export async function listScoringUsers(
  db: Db,
): Promise<{ userId: string; profile: Profile; keys: ScoringKey[] }[]> {
  const rows = await db
    .select({
      userId: users.id,
      profile: {
        profileText: profiles.profileText,
        keywords: profiles.keywords,
        excludeTerms: profiles.excludeTerms,
        minScore: profiles.minScore,
        alertsPaused: profiles.alertsPaused,
      },
      key: {
        id: llmKeys.id,
        provider: llmKeys.provider,
        priority: llmKeys.priority,
        keyEnc: llmKeys.keyEnc,
        keyVersion: llmKeys.keyVersion,
        model: llmKeys.model,
        status: llmKeys.status,
      },
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .innerJoin(llmKeys, eq(llmKeys.userId, users.id))
    .where(
      and(
        eq(users.status, 'active'),
        isNotNull(users.onboardedAt),
        ne(llmKeys.status, 'invalid'),
      ),
    )
    .orderBy(asc(users.id), asc(llmKeys.priority));
  const byUser = new Map<
    string,
    { userId: string; profile: Profile; keys: ScoringKey[] }
  >();
  for (const r of rows) {
    const key = { ...r.key, priority: r.key.priority as 1 | 2 };
    const u = byUser.get(r.userId);
    if (u) u.keys.push(key);
    else
      byUser.set(r.userId, {
        userId: r.userId,
        profile: r.profile,
        keys: [key],
      });
  }
  return [...byUser.values()];
}

export async function setKeyStatus(
  db: Db,
  keyId: string,
  status: KeyStatus,
  error?: string,
): Promise<void> {
  await db
    .update(llmKeys)
    .set({
      status,
      lastError: error?.slice(0, 200) ?? null,
      ...(status === 'ok' && { lastOkAt: sql`now()` }),
    })
    .where(eq(llmKeys.id, keyId));
}

export async function resetRateLimitedKeys(db: Db): Promise<void> {
  await db
    .update(llmKeys)
    .set({ status: 'ok' })
    .where(eq(llmKeys.status, 'rate_limited'));
}

/** Replaces the user's key for this provider and the one at this priority, atomically. */
export async function upsertLlmKey(
  db: Db,
  userId: string,
  k: {
    provider: Provider;
    priority: 1 | 2;
    keyEnc: string;
    keyVersion: number;
    last4: string;
    model: string;
    status: KeyStatus;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(llmKeys)
      .where(
        and(
          eq(llmKeys.userId, userId),
          or(
            eq(llmKeys.provider, k.provider),
            eq(llmKeys.priority, k.priority),
          ),
        ),
      );
    await tx.insert(llmKeys).values({ userId, ...k, lastError: null });
  });
}
