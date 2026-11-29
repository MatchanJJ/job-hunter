import { formatAlert, type InlineKeyboard, type Logger } from '@jh/core';
import { markAlerted, markBlocked, pendingAlerts, type Db } from '@jh/db';

type Deps = {
  db: Db;
  send: (
    chatId: number,
    text: string,
    keyboard: InlineKeyboard,
  ) => Promise<void>;
  log: Logger;
};

// Duck-typed so this job never imports grammY.
function sendError(err: unknown): { code?: number; description?: string } {
  const e = err as { error_code?: unknown; description?: unknown } | null;
  return {
    ...(typeof e?.error_code === 'number' ? { code: e.error_code } : {}),
    ...(typeof e?.description === 'string'
      ? { description: e.description }
      : {}),
  };
}

export async function runAlert({ db, send, log }: Deps) {
  let sent = 0;
  let blocked = 0;
  const skip = new Set<string>();
  for (const { userId, chatId, job } of await pendingAlerts(db)) {
    if (skip.has(userId)) continue;
    try {
      const { text, keyboard } = formatAlert(job); // throws on a malformed id: treated like any send failure
      await send(chatId, text, keyboard);
    } catch (err) {
      const { code, description } = sendError(err);
      if (
        code === 403 ||
        (code === 400 && /chat not found/i.test(description ?? ''))
      ) {
        await markBlocked(db, userId);
        skip.add(userId);
        blocked += 1;
      } else {
        // No text or ids: the row stays 'scored' and retries next run.
        log.error(
          { type: err instanceof Error ? err.name : typeof err, code },
          'alert send failed',
        );
      }
      continue;
    }
    // Right after each send so a crash can never double-send.
    await markAlerted(db, userId, job.id, new Date());
    sent += 1;
  }
  return { sent, blocked };
}
