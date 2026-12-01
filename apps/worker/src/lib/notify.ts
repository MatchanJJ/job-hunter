import type { Logger } from '@jh/core';
import {
  claimNotice,
  getActiveChatId,
  listAdminChatIds,
  type Db,
  type notices,
} from '@jh/db';

export type NoticeKind = (typeof notices.$inferInsert)['kind'];
export type Notifier = {
  notify(userId: string, kind: NoticeKind, text: string): Promise<boolean>;
  notifyAdmins(text: string): Promise<void>;
};

const MANILA_OFFSET_MS = 8 * 3600_000; // Asia/Manila is UTC+8 year-round (no DST).
const DAY_MS = 24 * 3600_000;

export function manilaDayStart(now: Date): Date {
  const local = now.getTime() + MANILA_OFFSET_MS;
  return new Date(local - (local % DAY_MS) - MANILA_OFFSET_MS);
}

export function createNotifier(
  db: Db,
  sendMessage: (chatId: number, text: string) => Promise<void>,
  now: () => Date,
  log: Logger,
): Notifier {
  return {
    async notify(userId, kind, text) {
      const chatId = await getActiveChatId(db, userId);
      if (chatId === undefined) return false;
      const t = now();
      if (!(await claimNotice(db, userId, kind, t, manilaDayStart(t))))
        return false;
      try {
        await sendMessage(chatId, text);
        return true;
      } catch (err) {
        // A failed notice must never abort the caller's scoring; no error text (may echo the token).
        log.warn({ kind, type: (err as Error).name }, 'notice send failed');
        return false;
      }
    },
    async notifyAdmins(text) {
      try {
        for (const chatId of await listAdminChatIds(db))
          await sendMessage(chatId, text).catch(() =>
            // No error text: it can echo the bot token or message body.
            log.warn({ chatId }, 'admin alert send failed'),
          );
      } catch {
        // alerting must never break the caller
      }
    },
  };
}
