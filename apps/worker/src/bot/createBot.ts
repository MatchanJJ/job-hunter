import { autoRetry } from '@grammyjs/auto-retry';
import { apiThrottler } from '@grammyjs/transformer-throttler';
import type { Logger } from '@jh/core';
import type { Db } from '@jh/db';
import { Bot, BotError, GrammyError } from 'grammy';
import { registerCallbacks } from './callbacks';
import { registerCommands } from './commands';

export type BotDeps = {
  db: Db;
  log: Logger;
  appUrl?: string | undefined;
  now?: () => Date;
};

// Telegram allows ~30 msg/s globally; stay under at 25, and keep the default 1 msg/s per chat.
export const THROTTLE_OPTIONS = {
  global: {
    reservoir: 25,
    reservoirRefreshAmount: 25,
    reservoirRefreshInterval: 1000,
  },
};

export function createBot(token: string, deps: BotDeps): Bot {
  const bot = new Bot(token);
  bot.api.config.use(autoRetry());
  bot.api.config.use(apiThrottler(THROTTLE_OPTIONS));
  // R48: private chats only; groups and channels are ignored silently.
  const priv = bot.chatType('private');
  const d = { ...deps, now: deps.now ?? (() => new Date()) };
  registerCommands(priv, d);
  registerCallbacks(priv, d);
  bot.catch((err: BotError) => {
    // Never log message text, user ids or the error message (may echo the token).
    const e = err.error;
    deps.log.error(
      {
        type: e instanceof Error ? e.name : typeof e,
        code:
          e instanceof GrammyError
            ? e.error_code
            : (e as { code?: unknown }).code,
      },
      'bot handler failed',
    );
  });
  return bot;
}
