import { requireUser } from '@/lib/session';
import { KeyForm } from './KeyForm';

export default async function KeyStep() {
  await requireUser();
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <p className="text-muted text-sm">Step 1 of 4</p>
      <h1 className="mt-1 text-2xl font-semibold">Add your free AI key</h1>
      <p className="text-muted mt-2">
        Job Hunter uses it to score each job against your profile.
      </p>
      <KeyForm />
    </main>
  );
}
