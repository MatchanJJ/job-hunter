import { loadEnv } from '@jh/core';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ENCRYPTION_KEYS: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  APP_URL: z.url().transform((s) => s.replace(/\/+$/, '')),
});

let cached: z.infer<typeof schema> | undefined;

/** Parsed on first use, not at import, so `next build` runs without env. */
export const env = () => (cached ??= loadEnv(schema));
