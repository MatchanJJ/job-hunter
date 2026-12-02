import { getOnboardingStep } from '@jh/db';
import Link from 'next/link';
import { Check } from '@/components/icons';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db';
import { entryRedirect, inviteDefault } from '@/lib/guard';
import { activeSession, readSession } from '@/lib/session';
import { LandingForm } from './LandingForm';

const ERRORS: Record<string, string> = {
  invite_required: 'Job Hunter is invite-only. Ask Mark for an invite code.',
  invite: "That invite code doesn't work. Check it or ask for a new one.",
  cancelled: 'Google sign-in was cancelled.',
  disabled:
    "Your account is switched off. Ask Mark if you think that's a mistake.",
  no_refresh:
    "Google didn't give offline access — please try again and tick all boxes.",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    invite?: string | string[];
    deleted?: string;
  }>;
}) {
  const session = await readSession();
  const s = await activeSession(getDb(), session);
  if (s) {
    const step = await getOnboardingStep(getDb(), s.uid);
    redirect(entryRedirect(step));
  }
  const { error, invite, deleted } = await searchParams;
  const deletedNote = deleted === '1';
  const note = deletedNote
    ? 'Your account is deleted. Your Google Sheet stays in your Drive.'
    : error && Object.hasOwn(ERRORS, error)
      ? ERRORS[error]
      : '';
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-4 py-8 sm:py-16">
      <p className="flex items-center gap-2 font-semibold">
        <img src="/icon.svg" alt="" width={28} height={28} />
        Job Hunter
      </p>
      <h1 className="mt-10 text-3xl leading-tight font-semibold text-balance">
        Get job matches from OnlineJobs.ph, sent to your Telegram.
      </h1>
      <ul className="mt-6 flex flex-col gap-3">
        {[
          'We check OnlineJobs.ph every morning',
          'AI scores each job against your profile',
          'Strong matches go straight to Telegram',
        ].map((t) => (
          <li key={t} className="flex items-start gap-3">
            <span className="bg-primary/12 text-primary mt-0.5 grid size-6 place-items-center rounded-full text-sm">
              <Check />
            </span>
            {t}
          </li>
        ))}
      </ul>
      <div aria-live="polite">
        {note && (
          <p
            role={deletedNote ? 'status' : 'alert'}
            className={`mt-8 rounded-[10px] px-4 py-3 text-sm font-medium ${
              deletedNote
                ? 'bg-success/12 text-ink'
                : 'bg-danger/10 text-danger'
            }`}
          >
            {note}
          </p>
        )}
      </div>
      <LandingForm invite={inviteDefault(invite)} />
      <footer className="text-muted mt-auto flex gap-4 pt-12 text-sm">
        <Link href="/help" className="link">
          Setup guide
        </Link>
        <Link href="/privacy" className="link">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
