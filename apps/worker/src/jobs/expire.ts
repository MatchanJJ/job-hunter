import { expireOld, type Db } from '@jh/db';

export async function runExpire(deps: {
  db: Db;
  now?: () => number;
}): Promise<{ expired: number }> {
  const now = deps.now ?? Date.now;
  return { expired: await expireOld(deps.db, new Date(now())) };
}
