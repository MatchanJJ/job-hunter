import { getSettingsView } from '@jh/db';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { CreateSheetButton } from '../SettingsControls';
import { sections } from '../status';
import { StatusPill, SubpageHeader, type Status } from '../ui';

function Panel({
  id,
  title,
  status,
  summary,
  children,
}: {
  id: string;
  title: string;
  status: Status;
  summary: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="bg-surface mt-6 scroll-mt-6 rounded-xl p-4 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.05)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="text-lg font-semibold">
          {title}
        </h2>
        <StatusPill status={status} />
      </div>
      <p className="text-muted mt-1">{summary}</p>
      <div className="mt-4 flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

export default async function ConnectionsSettings() {
  const { uid } = await guardStep('settings');
  const v = await getSettingsView(getDb(), uid);
  const s = sections(v);
  return (
    <>
      <SubpageHeader title="Google & Telegram" />

      <Panel id="google" title="Google Sheet" {...s.google}>
        {v.google.sheetUrl && (
          <a
            href={v.google.sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
          >
            Open my sheet
          </a>
        )}
        <a
          href="/api/auth/google/start?consent=1&reconnect=1"
          className={
            s.google.status === 'attention' && v.google.status !== 'ok'
              ? 'btn-primary h-10 text-sm'
              : 'btn-secondary'
          }
        >
          Reconnect Google
        </a>
        {v.google.status === 'ok' && !v.google.sheetUrl && (
          <div className="w-full">
            <CreateSheetButton />
          </div>
        )}
      </Panel>
      <p className="text-muted mt-2 px-1 text-sm">
        Edits you make in the sheet are overwritten. Use the Telegram buttons to
        change a job&apos;s status.
      </p>

      <Panel id="telegram" title="Telegram" {...s.telegram}>
        <Link
          href="/onboarding/telegram"
          className={
            v.telegram.status === 'active'
              ? 'btn-secondary'
              : 'btn-primary h-10 text-sm'
          }
        >
          {v.telegram.status ? 'Re-link Telegram' : 'Link Telegram'}
        </Link>
      </Panel>
    </>
  );
}
