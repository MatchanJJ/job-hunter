import { escapeHtml, formatAlert } from '@jh/core';
import {
  findUserByTgUser,
  markActive,
  redeemLinkToken,
  setAlertsPaused,
  stats,
  topJobs,
} from '@jh/db';
import type { ChatTypeContext, Composer, Context } from 'grammy';

type C = ChatTypeContext<Context, 'private'>;
import type { BotDeps } from './createBot';

type Deps = BotDeps & { now: () => Date };

const HELP = [
  '<b>Commands</b>',
  '/top — your best jobs from the last 7 days',
  '/stats — counts by status',
  '/pause — stop alerts (scoring continues)',
  '/resume — turn alerts back on',
  '/settings — open your settings',
  '/help — this list',
].join('\n');

export function registerCommands(bot: Composer<C>, deps: Deps): void {
  const { db, appUrl, now } = deps;
  const reply = (ctx: C, text: string, extra = {}) =>
    ctx.reply(text, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  const invite = (ctx: C) =>
    reply(
      ctx,
      appUrl
        ? `Hi! Job Hunter is invite-only. Sign up at ${escapeHtml(appUrl)}.`
        : 'Hi! Job Hunter is invite-only.',
    );
  // Unlinked chats get the invite for everything; handlers only run for linked users.
  const linked =
    (fn: (ctx: C, userId: string) => Promise<unknown>) => async (ctx: C) => {
      const link = ctx.from && (await findUserByTgUser(db, ctx.from.id));
      if (!link) return void (await invite(ctx));
      await fn(ctx, link.userId);
    };

  bot.command('start', async (ctx) => {
    const token = ctx.match.trim();
    if (token && ctx.from) {
      const r = await redeemLinkToken(
        db,
        token,
        {
          chatId: ctx.chat.id,
          tgUserId: ctx.from.id,
          username: ctx.from.username,
        },
        now(),
      );
      await reply(
        ctx,
        r
          ? "Linked! I'll message you when a strong match shows up. First search: tomorrow 8 AM. Commands: /top /stats /pause /help"
          : 'That link expired — open Job Hunter and tap Connect Telegram again.',
      );
      return;
    }
    const link = ctx.from && (await findUserByTgUser(db, ctx.from.id));
    if (!link) return void (await invite(ctx));
    // Unblocking the bot and sending /start resumes alerts (TRD 7.4).
    if (link.status === 'blocked') await markActive(db, link.userId);
    await reply(ctx, "You're linked. Use /help.");
  });

  bot.command(
    'top',
    linked(async (ctx, userId) => {
      const list = await topJobs(db, userId, 7, 5, now());
      if (list.length === 0)
        return reply(ctx, 'No jobs in the last 7 days yet.');
      for (const j of list) {
        const { text, keyboard } = formatAlert(j);
        await reply(ctx, text, { reply_markup: keyboard });
      }
    }),
  );

  bot.command(
    'stats',
    linked(async (ctx, userId) => {
      const { last7: s, appliedAllTime } = await stats(db, userId, now());
      await reply(
        ctx,
        `<b>Last 7 days</b>\nScored ${s.scored} · Alerted ${s.alerted} · Applied ${s.applied} · Saved ${s.saved} · Skipped ${s.skipped}\n<b>All time</b>\nApplied ${appliedAllTime}`,
      );
    }),
  );

  bot.command(
    'pause',
    linked(async (ctx, userId) => {
      await setAlertsPaused(db, userId, true);
      await reply(
        ctx,
        'Alerts paused. Scoring continues — /resume turns them back on.',
      );
    }),
  );
  bot.command(
    'resume',
    linked(async (ctx, userId) => {
      await setAlertsPaused(db, userId, false);
      await reply(ctx, 'Alerts resumed.');
    }),
  );
  bot.command(
    'settings',
    linked((ctx) =>
      reply(
        ctx,
        appUrl
          ? `${escapeHtml(appUrl.replace(/\/$/, ''))}/settings`
          : 'The settings page is coming soon.',
      ),
    ),
  );

  // /help, unknown commands and any other message.
  bot.on(
    'message',
    linked((ctx) => reply(ctx, HELP)),
  );
}
