import { Steps } from '@/components/Steps';
import { guardStep } from '@/lib/step';
import { KeyForm } from './KeyForm';

export default async function KeyStep() {
  await guardStep('key');
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <Steps step={1} />
      <h1 className="mt-6 text-2xl font-semibold text-balance">
        Add your free AI key
      </h1>
      <p className="text-muted mt-2">
        Job Hunter uses it to score each job against your profile.
      </p>
      <KeyForm />
    </main>
  );
}
