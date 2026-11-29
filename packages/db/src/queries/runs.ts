import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { runs } from '../schema';

export async function startRun(db: Db, stage: string): Promise<number> {
  const [r] = await db
    .insert(runs)
    .values({ stage })
    .returning({ id: runs.id });
  return r!.id;
}

export async function finishRun(
  db: Db,
  id: number,
  r: { ok: boolean; stats: Record<string, number>; error?: string },
): Promise<void> {
  await db
    .update(runs)
    .set({
      finishedAt: new Date(),
      ok: r.ok,
      stats: r.stats,
      error: r.error ?? null,
    })
    .where(eq(runs.id, id));
}
