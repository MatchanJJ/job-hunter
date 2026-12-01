import { getOnboardingStep, type OnboardingStep } from '@jh/db';
import { redirect } from 'next/navigation';
import { getDb } from './db';
import { onboardingRedirect, settingsRedirect } from './guard';
import { requireUser, type Session } from './session';

/** Call at the top of every onboarding page and /settings: pages re-render on soft navigation, layouts don't. */
export async function guardStep(
  page: OnboardingStep | 'settings',
): Promise<Session & { step: OnboardingStep }> {
  const s = await requireUser();
  const step = await getOnboardingStep(getDb(), s.uid);
  const to =
    page === 'settings'
      ? settingsRedirect(step)
      : onboardingRedirect(step, page);
  if (to) redirect(to);
  return { ...s, step };
}
