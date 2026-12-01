import { loadEnv } from '@jh/core';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ENCRYPTION_KEYS: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  TELEGRAM_BOT_USERNAME: z
    .string()
    .min(1)
    .transform((s) => s.replace(/^@/, '')),
  APP_URL: z.url().transform((s) => s.replace(/\/+$/, '')),
});

let cached: z.infer<typeof schema> | undefined;

/** Parsed on first use, not at import, so `next build` runs without env. */
export const env = () => (cached ??= loadEnv(schema));

/** Server start: Next only logs a failing instrumentation hook and keeps serving 500s, so exit (TRD §4). */
export function checkEnvOrExit(): void {
  try {
    env();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
