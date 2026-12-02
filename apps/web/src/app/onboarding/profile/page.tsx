import { PROFILE_TEMPLATE } from '@jh/core';
import { getProfile } from '@jh/db';
import { getDb } from '@/lib/db';
import { OnboardingShell } from '@/components/OnboardingShell';
import { guardStep } from '@/lib/step';
import { ProfileForm } from './ProfileForm';

export default async function ProfileStep() {
  const { uid } = await guardStep('profile');
  const saved = await getProfile(getDb(), uid);
  return (
    <OnboardingShell
      step={2}
      title="Your profile and filters"
      intro={
        <>We match jobs against this and only alert you on strong matches.</>
      }
    >
      <ProfileForm
        initial={{
          profileText: saved?.profileText ?? PROFILE_TEMPLATE,
          keywords: saved?.keywords ?? [],
          excludeTerms: saved?.excludeTerms ?? [],
          minScore: saved?.minScore ?? 75,
        }}
      />
    </OnboardingShell>
  );
}
