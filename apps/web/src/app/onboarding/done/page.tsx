import { getGoogleConnection } from '@jh/db';
import Link from 'next/link';
import { AlertPreview } from '@/components/AlertPreview';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';

export default async function Done() {
  const { uid } = await guardStep('done');
  const conn = await getGoogleConnection(getDb(), uid);
  return (
    <main className="mx-auto grid max-w-5xl gap-10 px-4 py-8 md:min-h-dvh md:grid-cols-2 md:items-center md:gap-16 md:px-8">
      <section>
        <h1 className="text-3xl font-semibold md:text-4xl">
          You&apos;re set 🎉
        </h1>
        <p className="text-muted mt-2">
          Your first matches arrive after tomorrow&apos;s 8 AM run. Your digest
          comes at 8 PM.
        </p>
        <p className="text-muted mt-2 text-sm">
          How alerts, buttons and commands work:{' '}
          <Link href="/help#daily" className="link">
            setup guide
          </Link>
          .
        </p>
        <p className="mt-8 flex max-w-sm flex-col gap-3">
          {conn?.sheetUrl && (
            <a
              href={conn.sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary w-full"
            >
              Open my sheet
            </a>
          )}
          <Link
            href="/settings"
            className={
              conn?.sheetUrl
                ? 'btn-secondary h-12 w-full text-base'
                : 'btn-primary w-full'
            }
          >
            Settings
          </Link>
        </p>
      </section>
      <AlertPreview />
    </main>
  );
}
