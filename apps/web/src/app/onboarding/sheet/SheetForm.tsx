'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { createUserSheet } from './actions';

type Problem = 'reconnect' | 'retry' | null;

export function SheetForm({ initialUrl }: { initialUrl: string | null }) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [problem, setProblem] = useState<Problem>(null);
  const [pending, start] = useTransition();

  function create() {
    setProblem(null);
    start(async () => {
      try {
        const r = await createUserSheet();
        if (r.ok) setUrl(r.url);
        else setProblem(r.error);
      } catch {
        setProblem('retry');
      }
    });
  }

  const primary =
    'bg-primary text-surface inline-flex h-12 w-full items-center justify-center rounded-[10px] font-medium disabled:opacity-60';

  if (url)
    return (
      <div aria-live="polite" className="mt-6 flex flex-col gap-3">
        <p className="text-success font-medium">✓ Sheet ready</p>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline"
        >
          Open sheet
        </a>
        <button
          type="button"
          onClick={() => router.push('/onboarding/telegram')}
          className={`${primary} mt-4`}
        >
          Continue
        </button>
      </div>
    );

  return (
    <div className="mt-6 flex flex-col gap-3">
      <p role="alert" aria-live="polite" className="text-danger text-sm">
        {problem === 'retry' && "Couldn't create your sheet. Try again."}
        {problem === 'reconnect' &&
          'Google access expired. Reconnect to create your sheet.'}
      </p>
      {problem === 'reconnect' ? (
        <a href="/api/auth/google/start?consent=1" className={primary}>
          Reconnect Google
        </a>
      ) : (
        <button
          type="button"
          onClick={create}
          disabled={pending}
          className={primary}
        >
          {pending
            ? 'Creating your sheet…'
            : problem === 'retry'
              ? 'Retry'
              : 'Create my sheet'}
        </button>
      )}
    </div>
  );
}
