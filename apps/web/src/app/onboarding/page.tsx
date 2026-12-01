import { getOnboardingStep } from '@jh/db';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db';
import { entryRedirect } from '@/lib/guard';
import { requireUser } from '@/lib/session';

// Sign-in and the sheet reconnect path land here; send each user to their own step.
export default async function Onboarding() {
  const { uid } = await requireUser();
  redirect(entryRedirect(await getOnboardingStep(getDb(), uid)));
}
