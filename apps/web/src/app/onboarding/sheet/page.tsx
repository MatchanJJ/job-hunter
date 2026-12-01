import { getGoogleConnection } from '@jh/db';
import { getDb } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { SheetForm } from './SheetForm';

export default async function SheetStep() {
  const { uid } = await requireUser();
  const conn = await getGoogleConnection(getDb(), uid);
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <p className="text-muted text-sm">Step 3 of 4</p>
      <h1 className="mt-1 text-2xl font-semibold">Your tracker sheet</h1>
      <p className="text-muted mt-2">
        We&apos;ll create a &apos;Job Hunter&apos; sheet in your Google Drive
        and keep it updated. Edits you make there will be overwritten — use the
        Telegram buttons to change a job&apos;s status.
      </p>
      <SheetForm initialUrl={conn?.sheetUrl ?? null} />
    </main>
  );
}
