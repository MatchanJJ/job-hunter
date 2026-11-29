import type { Logger } from '@jh/core';

const ORDER = ['expire', 'collect', 'score', 'alert'] as const;

/** withRun already records and alerts; here a failed stage is only logged so the next one still runs. */
export async function runDaily(
  stages: Record<(typeof ORDER)[number], () => Promise<unknown>>,
  log: Logger,
): Promise<Record<(typeof ORDER)[number], 'ok' | 'failed'>> {
  const out = {} as Record<(typeof ORDER)[number], 'ok' | 'failed'>;
  for (const name of ORDER) {
    try {
      await stages[name]();
      out[name] = 'ok';
    } catch (err) {
      log.error(
        { type: err instanceof Error ? err.name : typeof err, stage: name },
        'daily stage failed, continuing',
      );
      out[name] = 'failed';
    }
  }
  return out;
}
