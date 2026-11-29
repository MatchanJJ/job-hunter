import { escapeHtml, type Logger } from '@jh/core';
import { finishRun, startRun, type Db } from '@jh/db';
import type { Notifier } from './notify';

export async function withRun<T>(
  db: Db,
  notifier: Pick<Notifier, 'notifyAdmins'>,
  log: Logger,
  stage: string,
  fn: (stats: Record<string, number>) => Promise<T>,
): Promise<T> {
  const id = await startRun(db, stage);
  const stats: Record<string, number> = {};
  log.info({ runId: id, stage }, 'run start');
  try {
    const out = await fn(stats);
    await finishRun(db, id, { ok: true, stats });
    log.info({ runId: id, stage, stats }, 'run end');
    return out;
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    log.error({ runId: id, stage, stats, error: msg }, 'run failed');
    try {
      await finishRun(db, id, { ok: false, stats, error: msg });
    } catch (finishErr) {
      // Never let bookkeeping replace the original error or skip the alert.
      log.error(
        { runId: id, stage, error: (finishErr as Error).message },
        'finishRun failed',
      );
    }
    await notifier.notifyAdmins(`🚨 ${stage} failed: ${escapeHtml(msg)}`);
    throw e;
  }
}
