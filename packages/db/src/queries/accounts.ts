import { and, eq, sql, type AnyColumn } from 'drizzle-orm';
import type { Db, Tx } from '../client';
import {
  googleConnections,
  llmKeys,
  profiles,
  telegramLinks,
  userRole,
  users,
} from '../schema';
import { redeemInvite } from './invites';

const present = (c: AnyColumn) => sql<boolean>`${c} IS NOT NULL`;

export type Role = (typeof userRole.enumValues)[number];
export type OnboardingStep = 'key' | 'profile' | 'sheet' | 'telegram' | 'done';
export type GoogleToken = {
  refreshTokenEnc: string;
  keyVersion: number;
  scopes: string;
};

export async function getOnboardingStep(
  db: Db,
  userId: string,
): Promise<OnboardingStep> {
  const [r] = await db
    .select({
      // Both keys (Groq and Gemini) are required to finish this step.
      key: sql<boolean>`(SELECT count(*) FROM ${llmKeys} WHERE ${llmKeys.userId} = ${users.id}) >= 2`,
      profile: present(profiles.userId),
      sheet: present(googleConnections.sheetId),
      telegram: present(telegramLinks.userId),
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .leftJoin(googleConnections, eq(googleConnections.userId, users.id))
    .leftJoin(telegramLinks, eq(telegramLinks.userId, users.id))
    .where(eq(users.id, userId));
  if (!r?.key) return 'key';
  if (!r.profile) return 'profile';
  if (!r.sheet) return 'sheet';
  if (!r.telegram) return 'telegram';
  return 'done';
}

export async function findUserBySub(
  db: Db,
  googleSub: string,
): Promise<{
  id: string;
  role: Role;
  disabled: boolean;
  onboarded: boolean;
  hasGoogleToken: boolean;
} | null> {
  const [r] = await db
    .select({
      id: users.id,
      role: users.role,
      disabled: sql<boolean>`${users.status} = 'disabled'`,
      onboarded: present(users.onboardedAt),
      hasGoogleToken: present(googleConnections.userId),
    })
    .from(users)
    .leftJoin(googleConnections, eq(googleConnections.userId, users.id))
    .where(eq(users.googleSub, googleSub));
  return r ?? null;
}

/** Stores a fresh refresh token (already encrypted) and marks the connection ok. */
export async function saveGoogleToken(
  db: Db | Tx,
  userId: string,
  t: GoogleToken,
): Promise<void> {
  const set = { ...t, status: 'ok' as const, lastError: null };
  await db
    .insert(googleConnections)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: googleConnections.userId, set });
}

export async function setGoogleSub(
  db: Db,
  userId: string,
  googleSub: string,
): Promise<void> {
  await db.update(users).set({ googleSub }).where(eq(users.id, userId));
}

/** Inserts the user, redeems the invite and stores the token atomically; null when the invite is not valid. */
export async function createInvitedUser(
  db: Db,
  u: { googleSub: string; email: string; name: string },
  inviteCode: string,
  token: GoogleToken,
  now: Date,
): Promise<string | null> {
  const rollback = new Error('invite rejected');
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values(u)
        .returning({ id: users.id });
      if (!(await redeemInvite(tx, inviteCode, row!.id, now))) throw rollback;
      await saveGoogleToken(tx, row!.id, token);
      return row!.id;
    });
  } catch (e) {
    if (e === rollback) return null;
    throw e;
  }
}

/** Role of an active user, or null (unknown or disabled). */
export async function getActiveRole(
  db: Db,
  userId: string,
): Promise<Role | null> {
  const [r] = await db
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.status, 'active')));
  return r?.role ?? null;
}

/** The signed-in user's own name, email and role, for their Settings page. */
export async function getAccountBasics(
  db: Db,
  userId: string,
): Promise<{ name: string; email: string; role: Role } | null> {
  const [r] = await db
    .select({ name: users.name, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  return r ?? null;
}

export async function hasOkGoogleConnection(
  db: Db,
  userId: string,
): Promise<boolean> {
  const r = await db
    .select({ id: googleConnections.userId })
    .from(googleConnections)
    .where(
      and(
        eq(googleConnections.userId, userId),
        eq(googleConnections.status, 'ok'),
      ),
    );
  return r.length > 0;
}

/** Promotes users with this email to admin; returns their ids. */
export async function promoteAdmin(db: Db, email: string): Promise<string[]> {
  const r = await db
    .update(users)
    .set({ role: 'admin' })
    .where(eq(sql`lower(${users.email})`, email.trim().toLowerCase()))
    .returning({ id: users.id });
  return r.map((x) => x.id);
}
