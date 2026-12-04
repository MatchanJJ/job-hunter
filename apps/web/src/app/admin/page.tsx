import { adminOverview } from '@jh/db';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, Check } from '@/components/icons';
import { getDb } from '@/lib/db';
import { env } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { CreateInvite } from './CreateInvite';

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const when = (d: Date | null) => (d ? fmt.format(d) : '—');

/** "5 min ago", "3 h ago", "2 d ago": scannable at a glance; the full time sits in the title. */
function ago(d: Date | null, now: Date): string {
  if (!d) return 'never';
  const m = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Top-level numbers only; camelCase keys read as words. */
function summary(stats: Record<string, unknown> | null): string {
  const parts = Object.entries(stats ?? {})
    .filter(([, v]) => typeof v === 'number')
    .map(
      ([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${v}`,
    );
  return parts.length ? parts.join(' · ') : '—';
}

type Tone = 'ok' | 'bad' | 'none';
const TONE: Record<Tone, string> = {
  ok: 'bg-success/15 text-success',
  bad: 'bg-warning/15 text-warning',
  none: 'bg-line text-muted',
};
function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[tone]}`}
    >
      {tone === 'ok' && <Check />}
      {tone === 'bad' && <Alert />}
      {children}
    </span>
  );
}

/** The first onboarding step this user hasn't done, in wizard order. */
function nextStep(u: {
  keyOk: boolean;
  keysWorking: number;
  profileOk: boolean;
  googleStatus: string | null;
  telegramStatus: string | null;
}): string {
  if (u.keysWorking < 2) return 'AI keys';
  if (!u.profileOk) return 'Profile & filters';
  if (!u.googleStatus) return 'Google sheet';
  if (!u.telegramStatus) return 'Telegram';
  return 'finishing up';
}

const surface =
  'bg-surface rounded-xl shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.05)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]';

function Tile({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: Tone;
}) {
  return (
    <div className={`${surface} p-4`}>
      <p className="text-muted text-sm">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${tone === 'bad' ? 'text-warning' : ''}`}
      >
        {value}
      </p>
      <p className="text-muted mt-0.5 truncate text-xs">{note}</p>
    </div>
  );
}

function Section({
  id,
  title,
  action,
  children,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <div className={`${surface} mt-3 overflow-x-auto`}>{children}</div>
    </section>
  );
}

const th =
  'text-muted px-4 py-2 text-left text-xs font-medium whitespace-nowrap';
const td =
  'px-4 py-3 align-top max-md:block max-md:py-0.5 max-md:before:text-muted max-md:before:mr-1.5 max-md:before:text-xs max-md:before:content-[attr(data-label)] max-md:empty:hidden';
// Phones: each row stacks into a small block with inline labels instead of scrolling sideways.
const table =
  'w-full text-sm md:min-w-[640px] max-md:[&_thead]:hidden max-md:[&_tr]:block max-md:[&_tr]:py-2.5';

export default async function Admin({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>;
}) {
  await requireAdmin();
  const o = await adminOverview(getDb());
  const now = new Date();
  const { show } = await searchParams;

  // Setup needs both keys, so a finished user with fewer than 2 working has a broken key.
  // Before setup is finished, missing keys are just unfinished setup, not a problem.
  const needs = (u: (typeof o.users)[number]) =>
    (!!u.onboardedAt && u.keysWorking < 2) ||
    (u.telegramStatus !== null && u.telegramStatus !== 'active') ||
    (u.googleStatus !== null && u.googleStatus !== 'ok');
  const attention = o.users.filter(needs);
  const onboarded = o.users.filter((u) => u.onboardedAt).length;
  const unfinished = o.users.filter((u) => !u.onboardedAt);
  const filter = show === 'attention' || show === 'unfinished' ? show : 'all';
  const users =
    filter === 'attention'
      ? attention
      : filter === 'unfinished'
        ? unfinished
        : o.users;

  const inviteState = (i: (typeof o.invites)[number]) =>
    i.usedAt ? 'used' : i.expiresAt && i.expiresAt <= now ? 'expired' : 'open';
  const open = o.invites.filter((i) => inviteState(i) === 'open').length;

  const collect = o.runs.find((r) => r.stage === 'collect');
  const collectFailed =
    !!collect?.lastFail &&
    (!collect.lastOk || collect.lastFail > collect.lastOk);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      {/* pr-12 leaves room for the fixed theme toggle in the corner. */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 pr-12 xl:pr-0">
        <h1 className="text-2xl font-semibold">Admin</h1>
        <Link href="/settings" className="link text-sm">
          Back to settings
        </Link>
      </div>
      <p className="text-muted mt-1">
        Setup status only. Profiles, matches and decisions stay private.
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Users"
          value={String(o.users.length)}
          note={`${onboarded} finished setup`}
        />
        <Tile
          label="Need attention"
          value={String(attention.length)}
          note={
            attention.length ? 'Key, Telegram or Google' : 'Everyone is working'
          }
          tone={attention.length ? 'bad' : undefined}
        />
        <Tile
          label="Open invites"
          value={String(open)}
          note={`${o.invites.length - open} used or expired`}
        />
        <Tile
          label="Daily collect"
          value={collect ? (collectFailed ? 'Failed' : 'OK') : '—'}
          note={
            collect ? `last success ${ago(collect.lastOk, now)}` : 'No run yet'
          }
          tone={collectFailed ? 'bad' : undefined}
        />
      </div>

      <Section
        id="users-h"
        title="Users"
        action={
          <nav aria-label="Filter users" className="flex gap-1 text-sm">
            {[
              ['all', 'All', o.users.length],
              ['attention', 'Need attention', attention.length],
              ['unfinished', 'Setup unfinished', unfinished.length],
            ].map(([key, label, n]) => {
              const current = filter === key;
              return (
                <Link
                  key={key}
                  href={key === 'all' ? '/admin' : `/admin?show=${key}`}
                  aria-current={current ? 'page' : undefined}
                  className={`rounded-lg px-3 py-1.5 transition-colors ${
                    current
                      ? 'bg-subtle text-ink font-medium'
                      : 'text-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {label} <span className="tabular-nums">{n}</span>
                </Link>
              );
            })}
          </nav>
        }
      >
        {users.length === 0 ? (
          <p className="text-muted px-4 py-6 text-sm">
            {filter === 'attention'
              ? 'Nobody needs attention right now.'
              : filter === 'unfinished'
                ? 'Everyone has finished setup.'
                : 'No users yet. Create an invite below.'}
          </p>
        ) : (
          <table className={table}>
            <thead className="border-line border-b">
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Setup</th>
                <th className={th}>Last scored</th>
                <th className={th}>Joined</th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className={td}>
                    <span className="block font-medium">
                      {u.name}
                      {u.role === 'admin' && (
                        <span className="text-muted font-normal"> · admin</span>
                      )}
                    </span>
                    <span className="text-muted block">{u.email}</span>
                  </td>
                  <td data-label="Setup" className={td}>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge
                        tone={
                          u.keysWorking >= 2
                            ? 'ok'
                            : u.onboardedAt
                              ? 'bad'
                              : 'none'
                        }
                      >
                        AI keys {Math.min(u.keysWorking, 2)}/2
                      </Badge>
                      <Badge tone={u.profileOk ? 'ok' : 'none'}>Profile</Badge>
                      <Badge
                        tone={
                          u.googleStatus === 'ok'
                            ? 'ok'
                            : u.googleStatus
                              ? 'bad'
                              : 'none'
                        }
                      >
                        Google
                        {u.googleStatus && u.googleStatus !== 'ok'
                          ? ` ${u.googleStatus}`
                          : ''}
                      </Badge>
                      <Badge
                        tone={
                          u.telegramStatus === 'active'
                            ? 'ok'
                            : u.telegramStatus
                              ? 'bad'
                              : 'none'
                        }
                      >
                        Telegram
                        {u.telegramStatus && u.telegramStatus !== 'active'
                          ? ` ${u.telegramStatus}`
                          : ''}
                      </Badge>
                    </span>
                    {!u.onboardedAt && (
                      <span className="text-muted mt-1 block text-xs">
                        Setup not finished · next: {nextStep(u)}
                      </span>
                    )}
                  </td>
                  <td
                    data-label="Last scored"
                    className={`${td} text-muted whitespace-nowrap`}
                  >
                    <span title={when(u.lastScoredAt)}>
                      {ago(u.lastScoredAt, now)}
                    </span>
                  </td>
                  <td
                    data-label="Joined"
                    className={`${td} text-muted whitespace-nowrap`}
                  >
                    {when(u.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="invites-h" title="Invites">
        <div className="border-line border-b p-4">
          <CreateInvite appUrl={env().APP_URL} />
        </div>
        {o.invites.length === 0 ? (
          <p className="text-muted px-4 py-6 text-sm">No invites yet.</p>
        ) : (
          <table className={table}>
            <thead className="border-line border-b">
              <tr>
                <th className={th}>Code</th>
                <th className={th}>Status</th>
                <th className={th}>Used by</th>
                <th className={th}>Created</th>
                <th className={th}>Expires</th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {o.invites.map((i) => {
                const state = inviteState(i);
                return (
                  <tr key={i.code}>
                    <td className={`${td} font-mono font-semibold`}>
                      {i.code}
                    </td>
                    <td data-label="Status" className={td}>
                      <Badge
                        tone={
                          state === 'open'
                            ? 'ok'
                            : state === 'expired'
                              ? 'bad'
                              : 'none'
                        }
                      >
                        {state === 'open'
                          ? 'Open'
                          : state === 'used'
                            ? 'Used'
                            : 'Expired'}
                      </Badge>
                    </td>
                    <td data-label="Used by" className={td}>
                      {i.usedByName ?? <span className="text-muted">—</span>}
                      {i.usedAt && (
                        <span className="text-muted block text-xs">
                          {when(i.usedAt)}
                        </span>
                      )}
                    </td>
                    <td
                      data-label="Created"
                      className={`${td} text-muted whitespace-nowrap`}
                    >
                      {when(i.createdAt)}
                    </td>
                    <td
                      data-label="Expires"
                      className={`${td} text-muted whitespace-nowrap`}
                    >
                      {i.expiresAt ? when(i.expiresAt) : 'Never'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="runs-h" title="Scheduled runs">
        {o.runs.length === 0 ? (
          <p className="text-muted px-4 py-6 text-sm">No runs yet.</p>
        ) : (
          <table className={table}>
            <thead className="border-line border-b">
              <tr>
                <th className={th}>Job</th>
                <th className={th}>Status</th>
                <th className={th}>Last success</th>
                <th className={th}>Last failure</th>
                <th className={th}>Latest numbers</th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {o.runs.map((r) => {
                const failed =
                  !!r.lastFail && (!r.lastOk || r.lastFail > r.lastOk);
                return (
                  <tr key={r.stage}>
                    <td className={`${td} font-medium whitespace-nowrap`}>
                      {r.stage.replace('_', ' ')}
                    </td>
                    <td data-label="Status" className={td}>
                      <Badge tone={failed ? 'bad' : r.lastOk ? 'ok' : 'none'}>
                        {failed ? 'Failed' : r.lastOk ? 'OK' : 'Never ran'}
                      </Badge>
                    </td>
                    <td
                      data-label="Last success"
                      className={`${td} text-muted whitespace-nowrap`}
                    >
                      <span title={when(r.lastOk)}>{ago(r.lastOk, now)}</span>
                    </td>
                    <td
                      data-label="Last failure"
                      className={`${td} text-muted whitespace-nowrap`}
                    >
                      <span title={when(r.lastFail)}>
                        {r.lastFail ? ago(r.lastFail, now) : '—'}
                      </span>
                    </td>
                    <td data-label="Numbers" className={`${td} text-muted`}>
                      {summary(r.stats)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>
    </main>
  );
}
