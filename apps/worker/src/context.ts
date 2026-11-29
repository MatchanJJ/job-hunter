import { createLogger, createPoliteFetcher } from '@jh/core';
import { createDb } from '@jh/db';
import { runCollect } from './jobs/collect';
import { loadWorkerEnv } from './env';
import { createNotifier } from './lib/notify';
import { withLock } from './lib/withLock';
import { withRun } from './lib/withRun';

export function createContext() {
  const env = loadWorkerEnv();
  const log = createLogger({ level: env.LOG_LEVEL });
  const db = createDb(env.DATABASE_URL);
  // shortcut: no Telegram bot until Task 19; replace with bot.api.sendMessage
  const notifier = createNotifier(
    db,
    async (chatId, text) => log.info({ chatId, text }, 'telegram stub'),
    () => new Date(),
  );
  const fetcher = createPoliteFetcher({
    minIntervalMs: 3000,
    timeoutMs: 20_000,
    retries: 3,
    backoffMs: 5000,
    userAgent: env.CRAWL_USER_AGENT,
  });
  const collect = async () => {
    const r = await withLock(db, 'daily', () =>
      withRun(db, notifier, 'collect', async (stats) => {
        const s = await runCollect({ db, fetcher, notifier, log });
        Object.assign(stats, s);
        return s;
      }),
    );
    if (r === 'locked') log.warn('collect skipped: lock held');
    return r;
  };
  return { db, log, jobs: { collect } };
}
