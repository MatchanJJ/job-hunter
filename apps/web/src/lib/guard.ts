import type { OnboardingStep } from '@jh/db';

const ORDER = [
  'key',
  'profile',
  'sheet',
  'telegram',
  'done',
] as const satisfies readonly OnboardingStep[];
// A renamed or added step must be listed here, or this stops compiling.
const _complete: Record<OnboardingStep, true> = Object.fromEntries(
  ORDER.map((s) => [s, true]),
) as Record<(typeof ORDER)[number], true>;
void _complete;

/** Where to send a user who opened /onboarding/<urlStep>, or null to allow it. */
export function onboardingRedirect(
  step: OnboardingStep,
  urlStep: string,
): string | null {
  if (step === 'done')
    // Settings links to /onboarding/telegram to re-link, so that stays open.
    return urlStep === 'done' || urlStep === 'telegram' ? null : '/settings';
  // Unknown segments sort last, so they land on the user's own step too.
  const at = (ORDER as readonly string[]).indexOf(urlStep);
  return at === -1 || at > ORDER.indexOf(step) ? `/onboarding/${step}` : null;
}

export function settingsRedirect(step: OnboardingStep): string | null {
  return step === 'done' ? null : `/onboarding/${step}`;
}

/** Where /onboarding itself sends a signed-in user: their own step, or Settings. */
export function entryRedirect(step: OnboardingStep): string {
  return settingsRedirect(step) ?? '/settings';
}

/** Telegram page [Continue] for an already-linked user. */
export function telegramContinueHref(step: OnboardingStep): string {
  return step === 'done' ? '/settings' : '/onboarding/done';
}

/** First ?invite= value, capped like the start route caps it. */
export function inviteDefault(v: string | string[] | undefined): string {
  return ((Array.isArray(v) ? v[0] : v) ?? '').trim().slice(0, 32);
}
