import { formatDigest, type InlineKeyboard, type Logger } from '@jh/core';
import { digestJobs, digestUsers, type Db } from '@jh/db';
import { manilaDayStart } from '../lib/notify';
import { blockIfUnreachable, sendError } from '../lib/sendError';

export type Send = (
  chatId: number,
  text: string,
  keyboard?: InlineKeyboard,
) => Promise<void>;

export async function runDigest(deps: {
  db: Db;
  send: Send;
  log: Logger;
  now?: () => Date;
}): Promise<{ users: number; messages: number }> {
  const { db, send, log } = deps;
  const dayStart = manilaDayStart((deps.now ?? (() => new Date()))());
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const list = await digestUsers(db);
  let messages = 0;
  for (const { userId, chatId } of list) {
    try {
      for (const text of formatDigest(
        await digestJobs(db, userId, dayStart, dayEnd),
      )) {
        await send(chatId, text);
        messages += 1;
      }
    } catch (err) {
      if (!(await blockIfUnreachable(db, userId, err)))
        // No text or ids.
        log.error(
          {
            type: err instanceof Error ? err.name : typeof err,
            code: sendError(err).code,
          },
          'digest failed',
        );
    }
  }
  return { users: list.length, messages };
}
