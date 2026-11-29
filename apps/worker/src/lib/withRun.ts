import { finishRun, startRun, type Db } from '@jh/db';
import type { Notifier } from './notify';

export async function withRun<T>(
  db: Db,
  notifier: Pick<Notifier, 'notifyAdmins'>,
  stage: string,
  fn: (stats: Record<string, number>) => Promise<T>,
): Promise<T> {
  const id = await startRun(db, stage);
  const stats: Record<string, number> = {};
  try {
    const out = await fn(stats);
    await finishRun(db, id, { ok: true, stats });
    return out;
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await finishRun(db, id, { ok: false, stats, error: msg });
    await notifier.notifyAdmins(`🚨 ${stage} failed: ${msg}`);
    throw e;
  }
}
