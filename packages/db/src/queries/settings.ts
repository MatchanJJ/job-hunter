import {
  COLLECT_KEYWORD_CAP,
  keywordFrequency,
  normalizeKeyword,
} from '@jh/core';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import {
  googleConnections,
  llmKeys,
  runs,
  telegramLinks,
  userJobs,
  users,
} from '../schema';
import type { KeyStatus, Provider } from './keys';
import { getProfile, type Profile } from './profiles';
import { listActiveKeywordInputs } from './users';

export type SettingsView = {
  keys: {
    provider: Provider;
    priority: 1 | 2;
    last4: string;
    status: KeyStatus;
  }[];
  profile: Profile | null;
  google: {
    status: 'ok' | 'expired' | 'revoked' | null;
    sheetUrl: string | null;
  };
  telegram: { status: 'active' | 'blocked' | null; username: string | null };
  alertsPaused: boolean;
  /** `Infinity` = not searched while the shared list is full. */
  keywords: { keyword: string; frequency: 'daily' | number }[];
};

/** Everything Settings shows; secrets never leave the DB layer (TRD §5.2). */
export async function getSettingsView(
  db: Db,
  userId: string,
): Promise<SettingsView> {
  const keys = await db
    .select({
      provider: llmKeys.provider,
      priority: llmKeys.priority,
      last4: llmKeys.last4,
      status: llmKeys.status,
    })
    .from(llmKeys)
    .where(eq(llmKeys.userId, userId))
    .orderBy(asc(llmKeys.priority));
  const [g] = await db
    .select({
      status: googleConnections.status,
      sheetId: googleConnections.sheetId,
      sheetUrl: googleConnections.sheetUrl,
    })
    .from(googleConnections)
    .where(eq(googleConnections.userId, userId));
  const [t] = await db
    .select({ status: telegramLinks.status, username: telegramLinks.username })
    .from(telegramLinks)
    .where(eq(telegramLinks.userId, userId));
  const profile = await getProfile(db, userId);

  let keywords: SettingsView['keywords'] = [];
  if (profile) {
    // Count this user even before onboarding finishes, so the badge is honest.
    const inputs = (await listActiveKeywordInputs(db)).filter(
      (i) => i.userId !== userId,
    );
    inputs.push({ userId, keywords: profile.keywords });
    const freq = keywordFrequency(inputs, COLLECT_KEYWORD_CAP);
    keywords = profile.keywords.map((k) => ({
      keyword: k,
      frequency: freq.get(normalizeKeyword(k)) ?? Infinity,
    }));
  }

  return {
    keys: keys.map((k) => ({ ...k, priority: k.priority as 1 | 2 })),
    profile,
    google: {
      status: g?.status ?? null,
      sheetUrl: g?.sheetId ? g.sheetUrl : null,
    },
    telegram: { status: t?.status ?? null, username: t?.username ?? null },
    alertsPaused: profile?.alertsPaused ?? false,
    keywords,
  };
}

/** R73: the only key can't go; removing priority 1 promotes the backup. */
export async function removeLlmKey(
  db: Db,
  userId: string,
  priority: 1 | 2,
): Promise<{ ok: true } | { ok: false; error: 'only_key' }> {
  return db.transaction(async (tx) => {
    const keys = await tx
      .select({ priority: llmKeys.priority })
      .from(llmKeys)
      .where(eq(llmKeys.userId, userId))
      .for('update');
    if (!keys.some((k) => k.priority === priority)) return { ok: true };
    if (keys.length < 2) return { ok: false, error: 'only_key' };
    await tx
      .delete(llmKeys)
      .where(and(eq(llmKeys.userId, userId), eq(llmKeys.priority, priority)));
    if (priority === 1)
      await tx
        .update(llmKeys)
        .set({ priority: 1 })
        .where(eq(llmKeys.userId, userId));
    return { ok: true };
  });
}

/** Reconnect: queue a full resync of the user's rows (TRD §7.6). */
export async function resetSheetSync(db: Db, userId: string): Promise<void> {
  await db
    .update(userJobs)
    // keep updated_at: the sheet's "Updated" column shows the job's last change
    .set({
      sheetRow: null,
      syncedAt: null,
      updatedAt: sql`${userJobs.updatedAt}`,
    })
    .where(eq(userJobs.userId, userId));
}

/** Deletes the user (cascade) and writes a PII-free audit row (TRD §5.2). */
export async function deleteUserAccount(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.id, userId));
    await tx
      .insert(runs)
      .values({ stage: 'account_delete', finishedAt: new Date(), ok: true });
  });
}
