import { getOnboardingStep } from '@jh/db';
import Link from 'next/link';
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
  const note =
    deleted === '1'
      ? 'Your account is deleted. Your Google Sheet stays in your Drive.'
      : error && Object.hasOwn(ERRORS, error)
        ? ERRORS[error]
        : '';
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">
        Get job matches from OnlineJobs.ph, sent to your Telegram.
      </h1>
      <ul className="mt-4 list-disc pl-5">
        <li>We check OnlineJobs.ph every morning</li>
        <li>AI scores each job against your profile</li>
        <li>Strong matches go straight to Telegram</li>
      </ul>
      <p aria-live="polite" className="mt-4 text-sm font-medium">
        {note}
      </p>
      <LandingForm invite={inviteDefault(invite)} />
      <footer className="mt-12 text-sm">
        <Link href="/privacy" className="text-primary underline">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
