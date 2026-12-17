import { loadEnv, parseKeyring } from '@jh/core';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  CRAWL_USER_AGENT: z.string().min(1),
  // loadEnv reports the variable name only, never parseKeyring's detail.
  ENCRYPTION_KEYS: z.string().refine((v) => {
    try {
      parseKeyring(v);
      return true;
    } catch {
      return false;
    }
  }),
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  APP_URL: z.url().transform((u) => u.replace(/\/+$/, '')),
  // Minimum 10 keeps the crawl polite to OnlineJobs.ph.
  POLL_INTERVAL_MINUTES: z.coerce.number().int().min(10).default(15),
  // Jobs older than this are deleted; 30 minimum keeps the 10-day scoring window safe.
  RETENTION_DAYS: z.coerce.number().int().min(30).default(90),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
});

export const loadWorkerEnv = () => loadEnv(schema);
