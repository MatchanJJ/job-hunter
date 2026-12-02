import { adminOverview } from '@jh/db';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Alert, Check } from '@/components/icons';
import { getDb } from '@/lib/db';
import { env } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { CreateInvite } from './CreateInvite';

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  dateStyle: 'medium',
  timeStyle: 'short',
  hour12: true,
});
const when = (d: Date | null) => (d ? fmt.format(d) : '—');

/** Top-level numbers only, e.g. "scored 3 · failed 0"; camelCase keys read as words. */
function summary(stats: Record<string, unknown> | null): string {
  const parts = Object.entries(stats ?? {})
    .filter(([, v]) => typeof v === 'number')
    .map(
      ([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${v}`,
    );
  return parts.length ? parts.join(' · ') : '—';
}

const PILLS = {
  ok: 'bg-success/15 text-success',
  bad: 'bg-warning/15 text-warning',
  none: 'bg-line text-muted',
};
const Pill = ({
  kind,
  children,
}: {
  kind: keyof typeof PILLS;
  children: ReactNode;
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${PILLS[kind]}`}
  >
    {kind === 'ok' && <Check />}
    {kind === 'bad' && <Alert />}
    {children}
  </span>
);

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section
      aria-labelledby={id}
      className="bg-surface mt-4 rounded-xl p-4 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.06)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]"
    >
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function Admin() {
  await requireAdmin();
  const o = await adminOverview(getDb());
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold">Admin</h1>
        <Link href="/settings" className="link text-sm">
          Back to settings
        </Link>
      </div>
      <p className="text-muted mt-1">
        Setup status only. Profiles, matches and decisions stay private.
      </p>

      <Card title="Invite codes">
        <CreateInvite appUrl={env().APP_URL} />
        <ul className="divide-line mt-3 divide-y text-sm">
          {o.invites.map((i) => (
            <li key={i.code} className="py-2">
              <span className="font-mono font-semibold">{i.code}</span>{' '}
              <span className="text-muted">
                created {when(i.createdAt)} · used by {i.usedByName ?? '—'} ·
                used {when(i.usedAt)} · expires{' '}
                {i.expiresAt ? when(i.expiresAt) : 'never'}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Users">
        <ul className="divide-line mt-3 divide-y text-sm">
          {o.users.map((u) => (
            <li key={u.id} className="flex flex-col gap-1 py-2">
              <span>
                <span className="font-medium">{u.name}</span>{' '}
                <span className="text-muted">{u.email}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <Pill kind={u.keyOk ? 'ok' : 'bad'}>Key</Pill>
                <Pill
                  kind={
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
                    : !u.telegramStatus
                      ? ' —'
                      : ''}
                </Pill>
                <Pill
                  kind={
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
                    : !u.googleStatus
                      ? ' —'
                      : ''}
                </Pill>
                <span className="text-muted">
                  scored {when(u.lastScoredAt)} · joined {when(u.createdAt)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Runs">
        <ul className="divide-line mt-3 divide-y text-sm">
          {o.runs.map((r) => (
            <li key={r.stage} className="py-2">
              <span className="flex items-center gap-2 font-medium">
                {r.stage.replace('_', ' ')}
                {r.lastFail && (!r.lastOk || r.lastFail > r.lastOk) && (
                  <Pill kind="bad">last run failed</Pill>
                )}
              </span>
              <span className="text-muted block">
                success {when(r.lastOk)} · failure {when(r.lastFail)}
              </span>
              <span className="text-muted block">{summary(r.stats)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </main>
  );
}
