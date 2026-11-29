import { decidedKeyboard, parseCallback } from '@jh/core';
import { decideJob, findUserByTgUser } from '@jh/db';
import type { ChatTypeContext, Composer, Context } from 'grammy';

type C = ChatTypeContext<Context, 'private'>;
import type { BotDeps } from './createBot';

const NOT_YOURS = "This job isn't on your list.";

export function registerCallbacks(
  bot: Composer<C>,
  { db, log, now }: BotDeps & { now: () => Date },
): void {
  bot.on('callback_query:data', async (ctx) => {
    let text: string | undefined;
    try {
      const parsed = parseCallback(ctx.callbackQuery.data);
      if (!parsed) return;
      // The presser's own link scopes the update, so a forwarded button can't touch another user's job.
      const link = await findUserByTgUser(db, ctx.from.id);
      const ok =
        link &&
        (await decideJob(db, link.userId, parsed.jobId, parsed.status, now()));
      if (!ok) {
        text = NOT_YOURS;
        return;
      }
      text = `Marked as ${parsed.status === 'applied' ? 'applied' : parsed.status === 'saved' ? 'saved' : 'skipped'}`;
      try {
        await ctx.editMessageReplyMarkup({
          reply_markup: decidedKeyboard(parsed.status),
        });
      } catch {
        log.debug('keyboard edit skipped (message old or unchanged)');
      }
    } finally {
      // Always answer, or the button spins; the answer itself may fail harmlessly.
      await ctx.answerCallbackQuery(text ? { text } : undefined).catch(() => {
        log.debug('answerCallbackQuery failed');
      });
    }
  });
}
