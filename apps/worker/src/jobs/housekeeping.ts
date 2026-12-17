import { purgeOld, type Db } from '@jh/db';

export async function runHousekeeping(deps: {
  db: Db;
  retentionDays?: number;
  now?: () => number;
}): Promise<{ jobs: number; tokens: number; runs: number; pageTexts: number }> {
  return purgeOld(
    deps.db,
    new Date((deps.now ?? Date.now)()),
    deps.retentionDays,
  );
}
