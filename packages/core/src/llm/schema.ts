import { z } from 'zod';

// Lenient on harmless model variants (null, numbers as strings, comma-joined skills).
const nullToUndef = (v: unknown): unknown => (v === null ? undefined : v);
const text = z.preprocess(
  (v) => (typeof v === 'number' ? String(v) : nullToUndef(v)),
  z.string().optional(),
);

export const ScoreEntry = z
  .object({
    job_id: z.string(),
    score: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v),
      z.number().int().min(0).max(100),
    ),
    reasons: z.string(),
    red_flags: z.preprocess((v) => v ?? '', z.string()),
    employment_type: text,
    salary: text,
    hours_per_week: text,
    skills: z.preprocess(
      (v) =>
        typeof v === 'string'
          ? v
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean)
          : nullToUndef(v),
      z.array(z.string()).optional(),
    ),
  })
  // TRD 7.3 thresholds; the model's own fit is ignored so it can't contradict the score.
  .transform((e) => ({
    ...e,
    fit: (e.score >= 75 ? 'strong' : e.score >= 50 ? 'possible' : 'weak') as
      'strong' | 'possible' | 'weak',
  }));
export type ScoreEntry = z.infer<typeof ScoreEntry>;

// Entries stay unknown so one bad entry doesn't fail the batch.
export const ScoreResponse = z.object({ results: z.array(z.unknown()) });

/** Ids missing from `raw` appear in neither list; the caller treats them as failed. */
export function parseEntries(
  raw: unknown[],
  allowedIds: Set<string>,
): { valid: ScoreEntry[]; invalidIds: string[] } {
  const valid: ScoreEntry[] = [];
  const invalid = new Set<string>();
  for (const r of raw) {
    const id = (r as { job_id?: unknown } | null)?.job_id;
    if (typeof id !== 'string' || !allowedIds.has(id)) continue;
    const p = ScoreEntry.safeParse(r);
    if (p.success) {
      if (!valid.some((v) => v.job_id === id)) valid.push(p.data);
    } else invalid.add(id);
  }
  const ok = new Set(valid.map((v) => v.job_id));
  return { valid, invalidIds: [...invalid].filter((i) => !ok.has(i)) };
}
