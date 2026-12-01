import { GrammyError } from 'grammy';
import cron from 'node-cron';
import { createContext } from './context';

const { db, log, jobs, bot } = createContext();

const task = cron.schedule(
  '0 8 * * *',
  () => {
    void jobs
      .daily()
      .catch((err: unknown) => log.error({ err }, 'daily failed'));
  },
  { timezone: 'Asia/Manila' },
);

const manila = { timezone: 'Asia/Manila' };
const digestTask = cron.schedule(
  '0 20 * * *',
  () => {
    void jobs
      .digest()
      .catch((err: unknown) => log.error({ err }, 'digest failed'));
  },
  manila,
);
const weeklyTask = cron.schedule(
  '0 18 * * 0',
  () => {
    void jobs
      .weekly()
      .catch((err: unknown) => log.error({ err }, 'weekly failed'));
  },
  manila,
);
const sheetSyncTask = cron.schedule(
  '*/5 * * * *',
  () => {
    void jobs
      .sheetSync()
      .catch((err: unknown) => log.error({ err }, 'sheetSync failed'));
  },
  manila,
);
const housekeepingTask = cron.schedule(
  '30 3 * * *',
  () => {
    void jobs
      .housekeeping()
      .catch((err: unknown) => log.error({ err }, 'housekeeping failed'));
  },
  manila,
);

const shutdown = (): void => {
  void (async () => {
    await task.stop();
    await digestTask.stop();
    await weeklyTask.stop();
    await sheetSyncTask.stop();
    await housekeepingTask.stop();
    await bot.stop();
    await db.$client.end();
    process.exit(0);
  })();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
for (const ev of ['unhandledRejection', 'uncaughtException'] as const)
  process.on(ev, (err) => {
    log.fatal({ err }, ev);
    process.exit(1);
  });

// Long polling runs beside the cron; only the worker (never the CLI) polls.
void bot
  .start({
    allowed_updates: ['message', 'callback_query'],
    onStart: (me) => log.info({ username: me.username }, 'bot polling started'),
  })
  .catch((err: unknown) => {
    log.fatal(
      {
        type: (err as Error).name,
        code: err instanceof GrammyError ? err.error_code : undefined,
      },
      'bot polling stopped',
    );
    process.exit(1);
  });

log.info('worker started');
