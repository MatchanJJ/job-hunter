import { PROFILE_TEMPLATE } from '@jh/core';
import { getActiveRole, getSettingsView } from '@jh/db';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, Check } from '@/components/icons';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { ProfileForm } from '../onboarding/profile/ProfileForm';
import { setPaused } from './actions';
import { CreateSheetButton, DeleteAccount, KeyRow } from './SettingsControls';

type Pill = 'working' | 'attention' | 'unset';
const PILL: Record<Pill, [string, string]> = {
  working: ['Working', 'bg-success/15 text-success'],
  attention: ['Needs attention', 'bg-warning/15 text-warning'],
  unset: ['Not set', 'bg-line text-muted'],
};

function Card({
  title,
  pill,
  children,
}: {
  title: string;
  pill?: Pill;
  children: ReactNode;
}) {
  const id = `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section
      aria-labelledby={id}
      className="bg-surface mt-4 rounded-xl p-4 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.06)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {pill && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${PILL[pill][1]}`}
          >
            {pill === 'working' && <Check />}
            {pill === 'attention' && <Alert />}
            {PILL[pill][0]}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function frequencyText(f: 'daily' | number): string {
  if (f === 'daily') return 'Searched daily';
  if (!Number.isFinite(f)) return 'Not searched while the shared list is full';
  return `Searched every ${f} days`;
}

const secondary = 'btn-secondary';

export default async function Settings() {
  const { uid } = await guardStep('settings');
  const v = await getSettingsView(getDb(), uid);
  const isAdmin = (await getActiveRole(getDb(), uid)) === 'admin';
  const [k1, k2] = v.keys;
  const other = k1?.provider === 'gemini' ? 'groq' : 'gemini';
  const googleOk = v.google.status === 'ok' && !!v.google.sheetUrl;

  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <p className="text-muted mt-1">
        Matches arrive after the 8 AM run. Your digest comes at 8 PM.{' '}
        <Link href="/help" className="link">
          Setup guide
        </Link>
      </p>

      <Card title="Profile & filters" pill={v.profile ? 'working' : 'unset'}>
        {v.keywords.length > 0 && (
          <ul className="bg-subtle mt-3 flex flex-col gap-1 rounded-[10px] p-3 text-sm">
            {v.keywords.map((k) => (
              <li key={k.keyword} className="flex justify-between gap-2">
                <span className="font-medium">{k.keyword}</span>
                <span className="text-muted">{frequencyText(k.frequency)}</span>
              </li>
            ))}
          </ul>
        )}
        <ProfileForm
          next="/settings"
          submitLabel="Save"
          initial={{
            profileText: v.profile?.profileText ?? PROFILE_TEMPLATE,
            keywords: v.profile?.keywords ?? [],
            excludeTerms: v.profile?.excludeTerms ?? [],
            minScore: v.profile?.minScore ?? 75,
          }}
        />
        <p className="text-muted mt-2 text-sm">
          Changes apply from the next run.
        </p>
      </Card>

      <Card
        title="AI keys"
        pill={
          !k1
            ? 'unset'
            : v.keys.some((k) => k.status === 'invalid')
              ? 'attention'
              : 'working'
        }
      >
        <ul className="divide-line divide-y">
          <KeyRow
            provider={k1?.provider ?? 'groq'}
            priority={1}
            last4={k1?.last4 ?? null}
            attention={k1?.status === 'invalid'}
            onlyKey={!k2}
          />
          {k1 && (
            <KeyRow
              provider={k2?.provider ?? other}
              priority={2}
              last4={k2?.last4 ?? null}
              attention={k2?.status === 'invalid'}
              onlyKey={false}
            />
          )}
        </ul>
      </Card>

      <Card
        title="Google"
        pill={!v.google.status ? 'unset' : googleOk ? 'working' : 'attention'}
      >
        <p className="mt-3">
          {googleOk
            ? 'Connected'
            : v.google.status === 'ok'
              ? 'Connected, but your sheet is gone.'
              : 'Job Hunter lost access to your Google Sheet. Alerts still work.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {v.google.sheetUrl && (
            <a
              href={v.google.sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={secondary}
            >
              Open my sheet
            </a>
          )}
          <a
            href="/api/auth/google/start?consent=1&reconnect=1"
            className={secondary}
          >
            Reconnect
          </a>
        </div>
        {v.google.status === 'ok' && !v.google.sheetUrl && (
          <CreateSheetButton />
        )}
      </Card>

      <Card
        title="Telegram"
        pill={
          !v.telegram.status
            ? 'unset'
            : v.telegram.status === 'active'
              ? 'working'
              : 'attention'
        }
      >
        <p className="mt-3">
          {v.telegram.status === 'blocked'
            ? "We can't reach you. Unblock the bot and send /start, or re-link."
            : v.telegram.status
              ? v.telegram.username
                ? `Linked as @${v.telegram.username}`
                : 'Linked'
              : 'Not linked yet.'}
        </p>
        <Link href="/onboarding/telegram" className={`${secondary} mt-3`}>
          {v.telegram.status ? 'Re-link' : 'Link Telegram'}
        </Link>
      </Card>

      <Card title="Alerts">
        <p className="mt-3">
          {v.alertsPaused
            ? 'Alerts are paused. Your sheet still updates.'
            : 'Strong matches are sent to Telegram.'}
        </p>
        <form action={setPaused.bind(null, !v.alertsPaused)} className="mt-3">
          <button type="submit" className={secondary}>
            {v.alertsPaused ? 'Resume alerts' : 'Pause alerts'}
          </button>
        </form>
      </Card>

      <Card title="Account">
        <div className="mt-3 flex flex-wrap gap-2">
          {isAdmin && (
            <Link href="/admin" className={secondary}>
              Admin
            </Link>
          )}
          <form action="/api/auth/signout" method="post">
            <button type="submit" className={secondary}>
              Sign out
            </button>
          </form>
        </div>
      </Card>

      <Card title="Danger zone">
        <DeleteAccount />
      </Card>
    </main>
  );
}
