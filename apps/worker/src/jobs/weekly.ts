import {
  decryptSecret,
  formatWeekly,
  type Logger,
  type suggestKeywords,
  type WeeklySuggestions,
} from '@jh/core';
import { listScoringUsers, weeklyStats, weeklyUsers, type Db } from '@jh/db';
import { blockIfUnreachable, sendError } from '../lib/sendError';
import type { Send } from './digest';

export async function runWeekly(deps: {
  db: Db;
  keyring: Map<number, Buffer>;
  send: Send;
  log: Logger;
  llm: { suggestKeywords: typeof suggestKeywords };
  now?: () => Date;
}): Promise<{ users: number }> {
  const { db, keyring, send, log, llm } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const list = await weeklyUsers(db);
  const scoring = new Map(
    (await listScoringUsers(db)).map((u) => [u.userId, u]),
  );
  for (const { userId, chatId } of list) {
    try {
      const stats = await weeklyStats(db, userId, now);
      const su = scoring.get(userId);
      let suggestions: WeeklySuggestions | null = null;
      for (const k of su?.keys ?? []) {
        try {
          suggestions = await llm.suggestKeywords(
            k.provider,
            decryptSecret(k.keyEnc, k.keyVersion, keyring),
            k.model,
            {
              profileText: su!.profile.profileText,
              keywordStats: stats.keywords,
            },
          );
          break;
        } catch {
          // Next key; score owns key status.
        }
      }
      await send(chatId, formatWeekly(stats, suggestions));
    } catch (err) {
      if (!(await blockIfUnreachable(db, userId, err)))
        log.error(
          {
            type: err instanceof Error ? err.name : typeof err,
            code: sendError(err).code,
          },
          'weekly failed',
        );
    }
  }
  return { users: list.length };
}
