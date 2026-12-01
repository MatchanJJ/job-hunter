export type SheetJob = {
  id: string;
  url: string;
  title: string;
  salary: string | null;
  employmentType: string | null;
  hoursPerWeek: string | null;
  foundAt: Date;
};
export type SheetUserJob = {
  score: number | null;
  fit: string | null;
  status: string;
  reasons: string | null;
  redFlags: string | null;
  updatedAt: Date;
};

const MANILA_OFFSET_MS = 8 * 3600_000; // Asia/Manila is UTC+8 year-round (no DST).
const manila = (d: Date) =>
  new Date(d.getTime() + MANILA_OFFSET_MS)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ');

// Values are written USER_ENTERED; a leading ' keeps untrusted web text from becoming a formula.
const text = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
};

/** One sheet row in SHEET_HEADERS order (DESIGN-BRIEF §7). */
export function toSheetRow(job: SheetJob, uj: SheetUserJob): string[] {
  return [
    text(job.id),
    text(job.title),
    text(uj.score),
    text(uj.fit),
    text(uj.status),
    text(job.salary),
    text(job.employmentType),
    text(job.hoursPerWeek),
    text(uj.reasons),
    text(uj.redFlags),
    `=HYPERLINK("${job.url.replaceAll('"', '""')}","Open")`,
    manila(job.foundAt),
    manila(uj.updatedAt),
  ];
}
