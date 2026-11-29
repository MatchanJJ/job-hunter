import { formatAlert, type InlineKeyboard, type Logger } from '@jh/core';
import { markAlerted, pendingAlerts, type Db } from '@jh/db';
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

export async function runAlert({ db, send, log }: Deps) {
  let sent = 0;
  let blocked = 0;
  const skip = new Set<string>();
  for (const { userId, chatId, job } of await pendingAlerts(db)) {
    if (skip.has(userId)) continue;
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
  return { sent, blocked };
}
