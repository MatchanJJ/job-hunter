import { and, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../client';
import { profiles, telegramLinks, users } from '../schema';

/** Active, onboarded users; paused alerts still count (pausing stops alerts, not crawling). */
export async function listActiveKeywordInputs(
  db: Db,
): Promise<{ userId: string; keywords: string[] }[]> {
  return db
    .select({ userId: users.id, keywords: profiles.keywords })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(users.status, 'active'), isNotNull(users.onboardedAt)));
}

export async function getActiveChatId(
  db: Db,
  userId: string,
): Promise<number | undefined> {
  const [r] = await db
    .select({ chatId: telegramLinks.chatId })
    .from(telegramLinks)
    .where(
      and(eq(telegramLinks.userId, userId), eq(telegramLinks.status, 'active')),
    );
  return r?.chatId;
}

export async function listAdminChatIds(db: Db): Promise<number[]> {
  const rows = await db
    .select({ chatId: telegramLinks.chatId })
    .from(telegramLinks)
    .innerJoin(users, eq(users.id, telegramLinks.userId))
    .where(and(eq(telegramLinks.status, 'active'), eq(users.role, 'admin')));
  return rows.map((r) => r.chatId);
}
