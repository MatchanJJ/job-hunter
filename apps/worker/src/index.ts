import cron from 'node-cron';
import { createContext } from './context';

const { db, log, jobs } = createContext();

const task = cron.schedule(
  '0 8 * * *',
  () => {
    void jobs
      .collect()
      .catch((err: unknown) => log.error({ err }, 'collect failed'));
  },
  { timezone: 'Asia/Manila' },
);

const shutdown = (): void => {
  void (async () => {
    await task.stop();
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

log.info('worker started');
