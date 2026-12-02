import { OnboardingShell } from '@/components/OnboardingShell';
import { guardStep } from '@/lib/step';
import { KeyForm } from './KeyForm';

export default async function KeyStep() {
  await guardStep('key');
  return (
    <OnboardingShell
      step={1}
      title="Add your free AI key"
      intro={<>Job Hunter uses it to score each job against your profile.</>}
    >
      <KeyForm />
    </OnboardingShell>
  );
}
