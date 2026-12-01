import { getGoogleConnection } from '@jh/db';
import Link from 'next/link';
import { getDb } from '@/lib/db';
import { requireUser } from '@/lib/session';

export default async function Done() {
  const { uid } = await requireUser();
  const conn = await getGoogleConnection(getDb(), uid);
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">You&apos;re set 🎉</h1>
      <p className="text-muted mt-2">
        Your first matches arrive after tomorrow&apos;s 8 AM run. Your digest
        comes at 8 PM.
      </p>
      <p className="mt-6 flex gap-4">
        <Link href="/settings" className="text-primary underline">
          Settings
        </Link>
        {conn?.sheetUrl && (
          <a
            href={conn.sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline"
          >
            Open my sheet
          </a>
        )}
      </p>
    </main>
  );
}
