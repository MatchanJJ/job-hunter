import { PROFILE_TEMPLATE } from '@jh/core';
import { getSettingsView } from '@jh/db';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { ProfileForm } from '../../onboarding/profile/ProfileForm';
import { SubpageHeader } from '../ui';

function frequencyText(f: 'daily' | number): string {
  if (f === 'daily') return 'Searched daily';
  if (!Number.isFinite(f)) return 'Waiting for a free slot';
  return `Every ${f} days`;
}

export default async function ProfileSettings() {
  const { uid } = await guardStep('settings');
  const v = await getSettingsView(getDb(), uid);
  return (
    <>
      <SubpageHeader
        title="Profile & filters"
        intro="What the AI matches jobs against. Changes apply from the next 8 AM run."
      />
      {v.keywords.length > 0 && (
        <section aria-labelledby="search-h" className="mt-6">
          <h2 id="search-h" className="text-muted text-sm font-medium">
            How often each keyword is searched
          </h2>
          <ul className="bg-subtle mt-2 flex flex-col gap-1 rounded-[10px] p-3 text-sm">
            {v.keywords.map((k) => (
              <li key={k.keyword} className="flex justify-between gap-2">
                <span className="font-medium">{k.keyword}</span>
                <span className="text-muted">{frequencyText(k.frequency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ProfileForm
        template={PROFILE_TEMPLATE}
        next="/settings"
        submitLabel="Save changes"
        initial={{
          profileText: v.profile?.profileText ?? '',
          keywords: v.profile?.keywords ?? [],
          excludeTerms: v.profile?.excludeTerms ?? [],
          minScore: v.profile?.minScore ?? 75,
        }}
      />
    </>
  );
}
