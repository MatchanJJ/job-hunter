import { z } from 'zod';

export const ScoreEntry = z.object({
  job_id: z.string(),
  score: z.number().int().min(0).max(100),
  fit: z.enum(['strong', 'possible', 'weak']),
  reasons: z.string(),
  red_flags: z.string().default(''),
  employment_type: z.string().optional(),
  salary: z.string().optional(),
  hours_per_week: z.string().optional(),
  skills: z.array(z.string()).optional(),
});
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
