import {
  createLinkToken,
  getTelegramLink,
  latestLinkTokenState,
  type Db,
} from '@jh/db';

export async function startTelegramLinkFor(
  db: Db,
  botUsername: string,
  userId: string,
  now: Date,
): Promise<{ url: string; expiresAt: string }> {
  const token = await createLinkToken(db, userId, now);
  return {
    url: `https://t.me/${botUsername}?start=${token}`,
    expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  };
}

/** Linked only when the newest token was redeemed, so an old link never reads as done (R62). */
export async function pollTelegramLinkFor(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ linked: boolean; username: string | null; expired: boolean }> {
  const t = await latestLinkTokenState(db, userId);
  if (!t?.usedAt)
    return {
      linked: false,
      username: null,
      expired: !!t && t.expiresAt <= now,
    };
  const link = await getTelegramLink(db, userId);
  return { linked: true, username: link?.username ?? null, expired: false };
}
