import { getSettingsView } from '@jh/db';
import { OnboardingShell } from '@/components/OnboardingShell';
import { getDb } from '@/lib/db';
import { keySlots } from '@/lib/keySlots';
import { guardStep } from '@/lib/step';
import { KeyForm } from './KeyForm';

export default async function KeyStep() {
  const { uid } = await guardStep('key');
  const { keys } = await getSettingsView(getDb(), uid);
  return (
    <OnboardingShell
      step={1}
      title="Add your two free AI keys"
      intro={
        <>
          Job Hunter uses them to score each job against your profile. Both are
          free and both are required.
        </>
      }
    >
      <KeyForm slots={keySlots(keys)} />
    </OnboardingShell>
  );
}
