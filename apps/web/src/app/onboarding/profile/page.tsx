import { PROFILE_TEMPLATE } from '@jh/core';
import { getProfile } from '@jh/db';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { ProfileForm } from './ProfileForm';

export default async function ProfileStep() {
  const { uid } = await guardStep('profile');
  const saved = await getProfile(getDb(), uid);
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <p className="text-muted text-sm">Step 2 of 4</p>
      <h1 className="mt-1 text-2xl font-semibold">Your profile and filters</h1>
      <p className="text-muted mt-2">
        We match jobs against this and only alert you on strong matches.
      </p>
      <ProfileForm
        initial={{
          profileText: saved?.profileText ?? PROFILE_TEMPLATE,
          keywords: saved?.keywords ?? [],
          excludeTerms: saved?.excludeTerms ?? [],
          minScore: saved?.minScore ?? 75,
        }}
      />
    </main>
  );
}
