/**
 * One-off import of the old n8n sheet's `jobs` tab (CSV export) for one user.
 *
 * Usage: pnpm tsx scripts/import-n8n-history.ts --user <email> --csv <path> [--dry-run]
 *
 * Jobs: missing ids are inserted, existing rows stay untouched. user_jobs: a decided
 * status (applied/saved/skipped) beats an undecided one, between two decided rows the
 * later decided_at wins, otherwise the existing row is kept. Written rows get
 * synced_at NULL (re-synced); new rows also get sheet_row NULL, existing rows keep theirs
 * so sheet sync updates the old line instead of appending a duplicate (R90). Prints counts only.
 * Env: DATABASE_URL (required).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'csv-parse/sync';
import { sql } from 'drizzle-orm';
import { mapN8nRow, type N8nUserJob } from '@jh/core';
import { createDb, jobs, userJobs, users, type Db } from '@jh/db';

export type ImportCounts = {
  jobsInserted: number;
  jobsExisting: number;
  userJobsWritten: number;
  userJobsKept: number;
  jobOnly: number;
  skipped: number;
};

export const EXPECTED_COLUMNS = [
  'job_id',
  'keyword',
  'title',
  'url',
  'found_at',
  'employment_type',
  'salary',
  'hours_per_week',
  'skills',
  'description',
  'score',
  'fit',
  'reasons',
  'red_flags',
  'status',
  'alerted_at',
  'applied_at',
  'updated_at',
];

const DECIDED = new Set(['applied', 'saved', 'skipped']);
const CHUNK = 500;

export async function resolveUser(db: Db, email: string): Promise<string> {
  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`);
  if (!u) throw new Error(`no user with email ${email.trim()}`);
  return u.id;
}

type Held = { status: string; decidedAt: Date | null };
/** True when the incoming row should replace the held one (R87). */
const wins = (inc: Held, held: Held): boolean => {
  const [di, dh] = [DECIDED.has(inc.status), DECIDED.has(held.status)];
  if (di !== dh) return di;
  if (!di) return false;
  return (inc.decidedAt?.getTime() ?? 0) > (held.decidedAt?.getTime() ?? 0);
};

class DryRun extends Error {}

export async function importHistory(
  db: Db,
  userId: string,
  csvText: string,
  dryRun: boolean,
): Promise<ImportCounts> {
  let headers: string[] = [];
  const records = parse(csvText, {
    columns: (h: string[]) => (headers = h),
    skip_records_with_empty_values: true,
    skip_empty_lines: true,
    bom: true,
    relax_column_count: true,
  }) as Record<string, string>[];
  const missing = EXPECTED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length)
    throw new Error(`CSV is missing columns: ${missing.join(', ')}`);
  const mapped = records.map(mapN8nRow);
  const good = mapped.filter((m) => m !== null);
  const counts: ImportCounts = {
    jobsInserted: 0,
    jobsExisting: 0,
    userJobsWritten: 0,
    userJobsKept: 0,
    jobOnly: good.filter((m) => !m.userJob).length,
    skipped: mapped.length - good.length,
  };
  const jobRows = [...new Map(good.map((m) => [m.job.id, m.job])).values()];
  const incoming = good.flatMap((m) => (m.userJob ? [m.userJob] : []));

  try {
    await db.transaction(async (tx) => {
      for (let i = 0; i < jobRows.length; i += CHUNK) {
        const chunk = jobRows.slice(i, i + CHUNK);
        const ins = await tx
          .insert(jobs)
          .values(chunk)
          .onConflictDoNothing()
          .returning({ id: jobs.id });
        counts.jobsInserted += ins.length;
        counts.jobsExisting += chunk.length - ins.length;
      }

      const held = new Map<string, Held>(
        (
          await tx
            .select()
            .from(userJobs)
            .where(sql`${userJobs.userId} = ${userId}`)
        ).map((r) => [r.jobId, r]),
      );
      const winners = new Map<string, N8nUserJob>();
      for (const uj of incoming) {
        const h = held.get(uj.jobId);
        if (!h || wins(uj, h)) {
          held.set(uj.jobId, uj);
          winners.set(uj.jobId, uj);
        }
      }
      const rows = [...winners.values()];
      for (let i = 0; i < rows.length; i += CHUNK)
        await tx
          .insert(userJobs)
          .values(
            rows.slice(i, i + CHUNK).map((r) => ({
              userId,
              ...r,
              syncedAt: null,
              sheetRow: null,
            })),
          )
          .onConflictDoUpdate({
            target: [userJobs.userId, userJobs.jobId],
            set: {
              status: sql`excluded.status`,
              score: sql`excluded.score`,
              fit: sql`excluded.fit`,
              reasons: sql`excluded.reasons`,
              redFlags: sql`excluded.red_flags`,
              scoredAt: sql`excluded.scored_at`,
              alertedAt: sql`excluded.alerted_at`,
              decidedAt: sql`excluded.decided_at`,
              updatedAt: sql`excluded.updated_at`,
              syncedAt: null,
            },
          });
      counts.userJobsWritten = rows.length;
      counts.userJobsKept = incoming.length - rows.length;
      if (dryRun) throw new DryRun();
    });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e; // rolled back on purpose
  }
  return counts;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      user: { type: 'string' },
      csv: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!values.user || !values.csv)
    throw new Error('usage: --user <email> --csv <path> [--dry-run]');
  const csvText = readFileSync(values.csv, 'utf8');
  const db = createDb(url);
  try {
    const userId = await resolveUser(db, values.user);
    const c = await importHistory(db, userId, csvText, !!values['dry-run']);
    const verb = values['dry-run'] ? 'would write' : 'wrote';
    console.log(
      `${verb}: ${c.jobsInserted} jobs inserted, ${c.jobsExisting} jobs existing, ` +
        `${c.userJobsWritten} user_jobs written, ${c.userJobsKept} user_jobs kept, ${c.jobOnly} job only (no user_jobs row), ${c.skipped} rows skipped`,
    );
  } finally {
    await db.$client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
