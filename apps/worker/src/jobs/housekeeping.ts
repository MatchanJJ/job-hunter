import { purgeOld, type Db } from '@jh/db';

export async function runHousekeeping(deps: {
  db: Db;
  now?: () => number;
}): Promise<{ tokens: number; runs: number; pageTexts: number }> {
  return purgeOld(deps.db, new Date((deps.now ?? Date.now)()));
}
