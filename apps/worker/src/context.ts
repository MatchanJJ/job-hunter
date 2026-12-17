import {
  createLogger,
  createPoliteFetcher,
  createSheetsClient,
  parseKeyring,
  refreshAccessToken,
  scoreBatch,
  suggestKeywords,
  type InlineKeyboard,
} from '@jh/core';
import { createDb } from '@jh/db';
import { createBot } from './bot/createBot';
import { CRAWL_LIMITS } from './crawlConfig';
import { runAlert } from './jobs/alert';
import { runCollect } from './jobs/collect';
import { runDaily } from './jobs/daily';
import { runDigest } from './jobs/digest';
import { runHousekeeping } from './jobs/housekeeping';
import { runExpire } from './jobs/expire';
import { runScore } from './jobs/score';
import { runSheetSync } from './jobs/sheetSync';
import { runWeekly } from './jobs/weekly';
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
  const send = async (
    chatId: number,
    text: string,
    keyboard?: InlineKeyboard,
  ): Promise<void> => {
    await bot.api.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      ...(keyboard && { reply_markup: keyboard }),
      link_preview_options: { is_disabled: true },
    });
  };
  const notifier = createNotifier(
    db,
    (chatId, text) => send(chatId, text),
    () => new Date(),
    log,
  );
  const fetcher = createPoliteFetcher({
    ...CRAWL_LIMITS,
    userAgent: env.CRAWL_USER_AGENT,
    onRetry: (err, attempt, waitMs) =>
      log.warn(
        { status: err.status, url: err.url, attempt, waitMs },
        'crawl retry after backoff',
      ),
  });
  const keyring = parseKeyring(env.ENCRYPTION_KEYS);
  const sheetAlerts = new Map<string, number>(); // daily admin-alert throttle for sheet sync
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
            send,
          }),
        ),
      ),
    digest: () =>
      withRun(db, notifier, log, 'digest', async (stats) =>
        Object.assign(stats, await runDigest({ db, log, send })),
      ),
    weekly: () =>
      withRun(db, notifier, log, 'weekly', async (stats) =>
        Object.assign(
          stats,
          await runWeekly({
            db,
            keyring,
            log,
            send,
            llm: { suggestKeywords },
          }),
        ),
      ),
    housekeeping: () =>
      withRun(db, notifier, log, 'housekeeping', async (stats) =>
        Object.assign(
          stats,
          await runHousekeeping({ db, retentionDays: env.RETENTION_DAYS }),
        ),
      ),
    sheetSync: () =>
      withRun(db, notifier, log, 'sheet_sync', async (stats) =>
        Object.assign(
          stats,
          await runSheetSync({
            db,
            keyring,
            notifier,
            log,
            appUrl: env.APP_URL,
            alerted: sheetAlerts,
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              refresh: refreshAccessToken,
              client: (token) => createSheetsClient(token),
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
  // Digest, weekly and sheet sync never block the pipeline, so they hold their own locks.
  const lockedAs =
    <T>(name: string, fn: () => Promise<T>) =>
    async () => {
      const r = await withLock(db, name, fn);
      if (r === 'locked') log.warn({ name }, 'skipped: lock held');
      return r;
    };
  return {
    db,
    log,
    bot,
    pollIntervalMinutes: env.POLL_INTERVAL_MINUTES,
    jobs: {
      digest: lockedAs('digest', stage.digest),
      weekly: lockedAs('weekly', stage.weekly),
      sheetSync: lockedAs('sheet_sync', stage.sheetSync),
      housekeeping: lockedAs('housekeeping', stage.housekeeping),
      collect: locked(stage.collect),
      expire: locked(stage.expire),
      score: locked(stage.score),
      alert: locked(stage.alert),
      daily: locked(() => runDaily(stage, log)),
    },
  };
}
