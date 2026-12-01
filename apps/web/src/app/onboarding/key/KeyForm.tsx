'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveLlmKey } from './actions';

type Provider = 'groq' | 'gemini';
const NAME: Record<Provider, string> = { groq: 'Groq', gemini: 'Gemini' };

function KeyField({
  provider,
  priority,
  onSaved,
}: {
  provider: Provider;
  priority: 1 | 2;
  onSaved: (last4: string) => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const id = `key-${priority}`;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    start(async () => {
      const r = await saveLlmKey({ provider, apiKey, priority });
      if (r.ok) {
        setApiKey('');
        onSaved(r.last4);
      } else
        setError(
          r.error === 'invalid'
            ? `That key didn't work. Copy it again from ${NAME[provider]}.`
            : `Couldn't reach ${NAME[provider]}. Try again.`,
        );
    });
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
      <label htmlFor={id} className="font-medium">
        {NAME[provider]} key
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          required
          className="border-line bg-surface h-12 min-w-0 flex-1 rounded-[10px] border px-3"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-pressed={show}
          className="border-line h-12 rounded-[10px] border px-3"
        >
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      <p className="text-muted text-sm">
        Your key is encrypted and only used to score jobs for you. Nobody can
        see it — not even the admin.
      </p>
      <p role="alert" aria-live="polite" className="text-danger text-sm">
        {error}
      </p>
      <button
        type="submit"
        disabled={pending}
        className="bg-primary text-surface h-12 rounded-[10px] font-medium disabled:opacity-60"
      >
        {pending ? 'Checking your key…' : 'Test & save'}
      </button>
    </form>
  );
}

export function KeyForm() {
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>('groq');
  const [backup, setBackup] = useState(false);
  const [backupLast4, setBackupLast4] = useState('');
  const other: Provider = provider === 'groq' ? 'gemini' : 'groq';

  return (
    <>
      <fieldset className="border-line mt-6 grid grid-cols-2 gap-1 rounded-[10px] border p-1">
        <legend className="sr-only">AI provider</legend>
        {(['groq', 'gemini'] as const).map((p) => (
          <label
            key={p}
            className={`flex h-10 cursor-pointer items-center justify-center rounded-lg has-[:focus-visible]:outline-2 ${
              provider === p ? 'bg-primary text-surface' : ''
            }`}
          >
            <input
              type="radio"
              name="provider"
              value={p}
              checked={provider === p}
              onChange={() => setProvider(p)}
              className="sr-only"
            />
            {NAME[p]}
            {p === 'groq' && (
              <span className="ml-2 text-xs opacity-80">easiest</span>
            )}
          </label>
        ))}
      </fieldset>
      <KeyField
        key={provider}
        provider={provider}
        priority={1}
        onSaved={() => router.push('/onboarding/profile')}
      />
      <a
        href="/help/llm-keys"
        className="text-primary mt-4 inline-block underline"
      >
        How do I get a free key? (2 min)
      </a>
      <div className="border-line mt-8 border-t pt-4">
        {backupLast4 ? (
          <p aria-live="polite">
            Backup {NAME[other]} key saved (ends in {backupLast4}).
          </p>
        ) : backup ? (
          <KeyField
            key={other}
            provider={other}
            priority={2}
            onSaved={setBackupLast4}
          />
        ) : (
          <button
            type="button"
            onClick={() => setBackup(true)}
            className="text-primary underline"
          >
            + Add a backup key (optional)
          </button>
        )}
      </div>
    </>
  );
}
