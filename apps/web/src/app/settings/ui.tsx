import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, Check } from '@/components/icons';

export type Status = 'working' | 'attention' | 'unset';

const STATUS: Record<Status, [string, string]> = {
  working: ['Working', 'bg-success/15 text-success'],
  attention: ['Needs attention', 'bg-warning/15 text-warning'],
  unset: ['Not set', 'bg-line text-muted'],
};

export function StatusPill({ status }: { status: Status }) {
  const [label, cls] = STATUS[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}
    >
      {status === 'working' && <Check />}
      {status === 'attention' && <Alert />}
      {label}
    </span>
  );
}

const Chevron = () => (
  <svg
    viewBox="0 0 16 16"
    width="1em"
    height="1em"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    className="text-muted shrink-0"
  >
    <path d="M6 3.5L10.5 8 6 12.5" />
  </svg>
);

/** A grouped list, like iOS Settings: one rounded surface, rows split by hairlines. */
export function Group({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-6">
      {title && (
        <h2 className="text-muted mb-2 px-1 text-sm font-medium">{title}</h2>
      )}
      <ul className="bg-surface divide-line divide-y overflow-hidden rounded-xl shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.05)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]">
        {children}
      </ul>
    </section>
  );
}

/** One tappable row: title, one-line summary, status, chevron. */
export function LinkRow({
  href,
  title,
  summary,
  status,
}: {
  href: string;
  title: string;
  summary: string;
  status?: Status;
}) {
  return (
    <li>
      <Link
        href={href}
        className="hover:bg-subtle flex min-h-16 items-center gap-3 px-4 py-3 transition-colors"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="text-muted block text-sm">{summary}</span>
          {status && (
            <span className="mt-1.5 block sm:hidden">
              <StatusPill status={status} />
            </span>
          )}
        </span>
        {status && (
          <span className="hidden sm:block">
            <StatusPill status={status} />
          </span>
        )}
        <Chevron />
      </Link>
    </li>
  );
}

/** A row that holds its own control on the right (a switch, a button). */
export function Row({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-h-16 flex-wrap items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {summary && <span className="text-muted block text-sm">{summary}</span>}
      </span>
      {children}
    </li>
  );
}

/** Subpage header: a back link on phones (desktop has the sidebar), then the title. */
export function SubpageHeader({
  title,
  intro,
}: {
  title: string;
  intro?: string;
}) {
  return (
    <header>
      <Link href="/settings" className="link text-sm md:hidden">
        ← Settings
      </Link>
      <h1 className="mt-3 text-2xl font-semibold md:mt-0">{title}</h1>
      {intro && <p className="text-muted mt-1">{intro}</p>}
    </header>
  );
}
