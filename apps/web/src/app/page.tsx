import { getOnboardingStep } from '@jh/db';
import Link from 'next/link';
import { AlertPreview } from '@/components/AlertPreview';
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
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 py-8 sm:px-8 lg:py-12">
      <header className="flex items-center gap-2 font-semibold">
        <img src="/icon.svg" alt="" width={28} height={28} />
        Job Hunter
      </header>

      <main className="mt-10 grid flex-1 gap-10 lg:mt-0 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:gap-16">
        <section>
          <h1 className="max-w-[18ch] text-3xl leading-tight font-semibold text-balance sm:text-4xl lg:text-5xl lg:leading-[1.08]">
            Get job matches from OnlineJobs.ph, sent to your Telegram.
          </h1>
          <ul className="mt-6 flex flex-col gap-3 lg:mt-8 lg:text-lg">
            {[
              'We check OnlineJobs.ph every morning',
              'AI scores each job against your profile',
              'Strong matches go straight to Telegram',
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span className="bg-primary/12 text-primary mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm lg:mt-1">
                  <Check />
                </span>
                {t}
              </li>
            ))}
          </ul>
          <div className="mt-10 hidden lg:block">
            <AlertPreview />
          </div>
        </section>

        <section
          aria-label="Join or sign in"
          className="lg:bg-surface lg:rounded-2xl lg:p-8 lg:shadow-[0_1px_2px_rgb(15_23_42/0.06),0_16px_40px_rgb(15_23_42/0.08)] lg:dark:shadow-none lg:dark:ring-1 lg:dark:ring-[var(--line)]"
        >
          <div aria-live="polite">
            {note && (
              <p
                role={deletedNote ? 'status' : 'alert'}
                className={`mb-6 rounded-[10px] px-4 py-3 text-sm font-medium ${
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
        </section>
      </main>

      <footer className="text-muted flex gap-4 pt-12 text-sm">
        <Link href="/help" className="link">
          Setup guide
        </Link>
        <Link href="/privacy" className="link">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
