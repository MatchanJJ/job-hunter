import { sql } from 'drizzle-orm';
import type { Db } from '../client';

/** TRD §7.1 housekeeping; each statement returns its affected row count. */
export async function purgeOld(db: Db, now: Date) {
  const day = 86_400_000;
  const ago = (d: number) => new Date(now.getTime() - d * day).toISOString();
  const count = async (q: ReturnType<typeof sql>) =>
    (await db.execute(q)).rows.length;
  return {
    tokens: await count(
      sql`DELETE FROM link_tokens WHERE expires_at < ${ago(1)}::timestamptz OR used_at < ${ago(1)}::timestamptz RETURNING 1`,
    ),
    runs: await count(
      sql`DELETE FROM runs WHERE started_at < ${ago(90)}::timestamptz RETURNING 1`,
    ),
    pageTexts: await count(
      sql`UPDATE jobs SET page_text = NULL WHERE page_text IS NOT NULL AND found_at < ${ago(30)}::timestamptz RETURNING 1`,
    ),
  };
}
