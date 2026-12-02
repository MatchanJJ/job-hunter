import { getGoogleConnection } from '@jh/db';
import { getDb } from '@/lib/db';
import { OnboardingShell } from '@/components/OnboardingShell';
import { guardStep } from '@/lib/step';
import { SheetForm } from './SheetForm';

export default async function SheetStep() {
  const { uid } = await guardStep('sheet');
  const conn = await getGoogleConnection(getDb(), uid);
  return (
    <OnboardingShell
      step={3}
      title="Your tracker sheet"
      intro={
        <>
          We&apos;ll create a &apos;Job Hunter&apos; sheet in your Google Drive
          and keep it updated. Edits you make there will be overwritten — use
          the Telegram buttons to change a job&apos;s status.
        </>
      }
    >
      <SheetForm initialUrl={conn?.sheetUrl ?? null} />
    </OnboardingShell>
  );
}
