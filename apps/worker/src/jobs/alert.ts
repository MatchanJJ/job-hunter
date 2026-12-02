import { formatAlert, type InlineKeyboard, type Logger } from '@jh/core';
import {
  everAlerted,
  markAlerted,
  pendingAlerts,
  skipBacklog,
  type Db,
} from '@jh/db';
import { blockIfUnreachable, sendError } from '../lib/sendError';

type Deps = {
  db: Db;
  send: (
    chatId: number,
    text: string,
    keyboard: InlineKeyboard,
  ) => Promise<void>;
  log: Logger;
};

/** A new user's first run would otherwise send up to 10 days of strong matches at once (Mark's call). */
export const FIRST_RUN_ALERT_CAP = 5;

export async function runAlert({ db, send, log }: Deps) {
  let sent = 0;
  let blocked = 0;
  const skip = new Set<string>();
  const pending = await pendingAlerts(db);
  const seen = await everAlerted(db, [
    ...new Set(pending.map((p) => p.userId)),
  ]);
  const taken = new Map<string, number>();
  const backlog = new Map<string, string[]>();
  // Rows arrive best score first per user, so the cap keeps each new user's top matches.
  for (const { userId, chatId, job } of pending) {
    if (skip.has(userId)) continue;
    if (!seen.has(userId)) {
      const n = taken.get(userId) ?? 0;
      if (n >= FIRST_RUN_ALERT_CAP) {
        backlog.set(userId, [...(backlog.get(userId) ?? []), job.id]);
        continue;
      }
      taken.set(userId, n + 1);
    }
    try {
      const { text, keyboard } = formatAlert(job); // throws on a malformed id: treated like any send failure
      await send(chatId, text, keyboard);
    } catch (err) {
      if (await blockIfUnreachable(db, userId, err)) {
        skip.add(userId);
        blocked += 1;
      } else {
        // No text or ids: the row stays 'scored' and retries next run.
        log.error(
          {
            type: err instanceof Error ? err.name : typeof err,
            code: sendError(err).code,
          },
          'alert send failed',
        );
      }
      continue;
    }
    // Right after each send so a crash can never double-send.
    await markAlerted(db, userId, job.id, new Date());
    sent += 1;
  }
  for (const [userId, ids] of backlog)
    if (!skip.has(userId)) await skipBacklog(db, userId, ids, new Date());
  return { sent, blocked };
}
