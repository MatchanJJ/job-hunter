import { loadEnv } from '@jh/core';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  CRAWL_USER_AGENT: z.string().min(1),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
});

export const loadWorkerEnv = () => loadEnv(schema);
