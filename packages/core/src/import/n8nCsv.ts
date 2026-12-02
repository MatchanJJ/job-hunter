/** DATABASE-SCHEMA §8: one parsed row of the old n8n sheet's `jobs` tab -> job + (optional) user_job. */
export type N8nJob = {
  id: string;
  url: string;
  title: string;
  employmentType: string | null;
  salary: string | null;
  hoursPerWeek: string | null;
  skills: string | null;
  description: string | null;
  detailStatus: 'done' | 'failed';
  keywordsHit: string[];
  foundAt: Date;
};

export type N8nUserJob = {
  jobId: string;
  status: 'scored' | 'alerted' | 'applied' | 'saved' | 'skipped' | 'expired';
  score: number | null;
  fit: 'strong' | 'possible' | 'weak' | null;
  reasons: string | null;
  redFlags: string | null;
  scoredAt: Date | null;
  alertedAt: Date | null;
  decidedAt: Date | null;
  updatedAt: Date;
};

const USER_STATUSES = new Set([
  'scored',
  'alerted',
  'applied',
  'saved',
  'skipped',
  'expired',
]);
const DECIDED = new Set(['applied', 'saved', 'skipped']);

const date = (s: string | undefined): Date | null => {
  const t = Date.parse((s ?? '').trim());
  return Number.isNaN(t) ? null : new Date(t);
};
const text = (s: string | undefined): string | null => s?.trim() || null;

/** Returns null for rows that cannot be imported (no job_id or unparseable found_at). */
export function mapN8nRow(
  row: Record<string, string>,
): { job: N8nJob; userJob: N8nUserJob | null } | null {
  const id = row.job_id?.trim();
  const foundAt = date(row.found_at);
  if (!id || !foundAt) return null;
  const description = text(row.description);
  const keyword = text(row.keyword);
  const job: N8nJob = {
    id,
    url: (row.url ?? '').trim(),
    title: (row.title ?? '').trim(),
    employmentType: text(row.employment_type),
    salary: text(row.salary),
    hoursPerWeek: text(row.hours_per_week),
    skills: text(row.skills),
    description,
    detailStatus: description ? 'done' : 'failed',
    keywordsHit: keyword ? [keyword] : [],
    foundAt,
  };
  const status = (row.status ?? '').trim().toLowerCase();
  if (!USER_STATUSES.has(status)) return { job, userJob: null }; // new / enriched / unknown
  const updatedAt = date(row.updated_at) ?? foundAt;
  const n = Number.parseInt(row.score ?? '', 10);
  const score = n >= 0 && n <= 100 ? n : null;
  const fit = ['strong', 'possible', 'weak'].find(
    (f) => f === row.fit?.trim().toLowerCase(),
  );
  return {
    job,
    userJob: {
      jobId: id,
      status: status as N8nUserJob['status'],
      score,
      fit: (fit as N8nUserJob['fit']) ?? null,
      reasons: text(row.reasons),
      redFlags: text(row.red_flags),
      scoredAt: score === null ? null : updatedAt,
      alertedAt: date(row.alerted_at),
      decidedAt: DECIDED.has(status)
        ? ((status === 'applied' ? date(row.applied_at) : null) ?? updatedAt)
        : null,
      updatedAt,
    },
  };
}
