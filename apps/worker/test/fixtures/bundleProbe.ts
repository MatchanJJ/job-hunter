// Bundled by bundle.test.ts. Uses the global AbortSignal like @jh/core does, which made
// esbuild rename abort-controller's class and broke node-fetch's signal check in grammY.
import { Bot } from 'grammy';

void AbortSignal.timeout(1000);
const bot = new Bot('1:fake', { client: { apiRoot: process.argv[2]! } });
bot.api.getMe().then(
  (me) => console.log(`ok ${me.username}`),
  (err: unknown) =>
    console.log(`fail ${String((err as { error?: unknown }).error ?? err)}`),
);
