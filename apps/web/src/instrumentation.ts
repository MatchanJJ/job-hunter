// Runs once at server start, not during `next build`.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs')
    (await import('./lib/env')).checkEnvOrExit();
}
