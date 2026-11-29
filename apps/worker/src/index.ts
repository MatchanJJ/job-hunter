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

const shutdown = (): void => {
  void (async () => {
    await task.stop();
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
  .start({ allowed_updates: ['message', 'callback_query'] })
  .catch((err: unknown) => {
    log.fatal({ type: (err as Error).name }, 'bot polling stopped');
    process.exit(1);
  });

log.info('worker started');
