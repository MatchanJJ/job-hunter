import {
  createLogger,
  createPoliteFetcher,
  parseKeyring,
  scoreBatch,
} from '@jh/core';
import { createDb } from '@jh/db';
import { createBot } from './bot/createBot';
import { CRAWL_LIMITS } from './crawlConfig';
import { runAlert } from './jobs/alert';
import { runCollect } from './jobs/collect';
import { runDaily } from './jobs/daily';
import { runExpire } from './jobs/expire';
import { runScore } from './jobs/score';
import { loadWorkerEnv } from './env';
import { createNotifier } from './lib/notify';
import { withLock } from './lib/withLock';
import { withRun } from './lib/withRun';

export function createContext() {
  const env = loadWorkerEnv();
  const log = createLogger({ level: env.LOG_LEVEL });
  const db = createDb(env.DATABASE_URL);
  const bot = createBot(env.TELEGRAM_BOT_TOKEN, {
    db,
    log,
    appUrl: env.APP_URL,
  });
  const notifier = createNotifier(
    db,
    async (chatId, text) => {
      await bot.api.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });
    },
    () => new Date(),
    log,
  );
  const fetcher = createPoliteFetcher({
    ...CRAWL_LIMITS,
    userAgent: env.CRAWL_USER_AGENT,
  });
  const keyring = parseKeyring(env.ENCRYPTION_KEYS);
  const stage = {
    expire: () => withRun(db, notifier, log, 'expire', () => runExpire({ db })),
    collect: () =>
      withRun(db, notifier, log, 'collect', (stats) =>
        runCollect({ db, fetcher, notifier, log, stats }),
      ),
    score: () =>
      withRun(db, notifier, log, 'score', async (stats) =>
        Object.assign(
          stats,
          await runScore({
            db,
            keyring,
            notifier,
            log,
            llm: { scoreBatch },
            appUrl: env.APP_URL,
          }),
        ),
      ),
    alert: () =>
      withRun(db, notifier, log, 'alert', async (stats) =>
        Object.assign(
          stats,
          await runAlert({
            db,
            log,
            send: async (chatId, text, keyboard) => {
              await bot.api.sendMessage(chatId, text, {
                parse_mode: 'HTML',
                reply_markup: keyboard,
                link_preview_options: { is_disabled: true },
              });
            },
          }),
        ),
      ),
  };
  // Every entry point shares the 'daily' lock so nothing overlaps the cron.
  const locked =
    <T>(fn: () => Promise<T>) =>
    async () => {
      const r = await withLock(db, 'daily', fn);
      if (r === 'locked') log.warn('skipped: lock held');
      return r;
    };
  return {
    db,
    log,
    bot,
    jobs: {
      collect: locked(stage.collect),
      expire: locked(stage.expire),
      score: locked(stage.score),
      alert: locked(stage.alert),
      daily: locked(() => runDaily(stage, log)),
    },
  };
}
