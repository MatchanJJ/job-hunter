'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Check } from '@/components/icons';
import { saveLlmKey } from './actions';

type Provider = 'groq' | 'gemini';
type SavedKey = { last4: string; rateLimited: boolean };
const NAME: Record<Provider, string> = { groq: 'Groq', gemini: 'Gemini' };

export function KeyField({
  provider,
  priority,
  onSaved,
}: {
  provider: Provider;
  priority: 1 | 2;
  onSaved: (r: { last4: string; rateLimited: boolean }) => void;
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
      let r: Awaited<ReturnType<typeof saveLlmKey>>;
      try {
        r = await saveLlmKey({ provider, apiKey, priority });
      } catch {
        setError(`Couldn't reach ${NAME[provider]}. Try again.`);
        return;
      }
      if (r.ok) {
        setApiKey('');
        onSaved(r);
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
          className="field flex-1 font-mono"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-pressed={show}
          className="btn-secondary h-12 w-16"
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
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? 'Checking your key…' : 'Test & save'}
      </button>
    </form>
  );
}

function Saved({
  last4,
  rateLimited,
}: {
  last4: string;
  rateLimited: boolean;
}) {
  return (
    <div aria-live="polite" className="mt-4">
      <p className="text-success flex items-center gap-2 font-medium">
        <Check /> Saved <span className="font-mono">••••{last4}</span>
      </p>
      {rateLimited && (
        <p className="text-muted mt-1 text-sm">
          The key is valid but rate-limited right now. Saved — it&apos;ll work
          once the limit resets.
        </p>
      )}
    </div>
  );
}

export function KeyForm() {
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>('groq');
  const [primary, setPrimary] = useState<SavedKey | null>(null);
  const [backup, setBackup] = useState(false);
  const [backupSaved, setBackupSaved] = useState<SavedKey | null>(null);
  const other: Provider = provider === 'groq' ? 'gemini' : 'groq';

  return (
    <>
      {!primary && (
        <fieldset className="border-line mt-6 grid grid-cols-2 gap-1 rounded-[10px] border p-1">
          <legend className="sr-only">AI provider</legend>
          {(['groq', 'gemini'] as const).map((p) => (
            <label
              key={p}
              className={`flex h-10 cursor-pointer items-center justify-center rounded-lg font-medium transition-colors has-[:focus-visible]:outline-2 ${
                provider === p
                  ? 'bg-primary text-surface'
                  : 'text-muted hover:bg-subtle hover:text-ink'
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
                <span
                  className={`ml-2 rounded-full px-1.5 py-0.5 text-xs ${
                    provider === p
                      ? 'bg-surface/20'
                      : 'bg-primary/12 text-primary'
                  }`}
                >
                  easiest
                </span>
              )}
            </label>
          ))}
        </fieldset>
      )}
      {primary ? (
        <Saved {...primary} />
      ) : (
        <KeyField
          key={provider}
          provider={provider}
          priority={1}
          onSaved={setPrimary}
        />
      )}
      <a href="/help/llm-keys" className="link mt-4 inline-block">
        How do I get a free key? (2 min)
      </a>
      {primary && (
        <>
          <div className="border-line mt-8 border-t pt-4">
            {backupSaved ? (
              <>
                <p>Backup {NAME[other]} key:</p>
                <Saved {...backupSaved} />
              </>
            ) : backup ? (
              <KeyField
                key={other}
                provider={other}
                priority={2}
                onSaved={setBackupSaved}
              />
            ) : (
              <button
                type="button"
                onClick={() => setBackup(true)}
                className="link"
              >
                + Add a backup key (optional)
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => router.push('/onboarding/profile')}
            className="btn-primary mt-8 w-full"
          >
            Continue
          </button>
        </>
      )}
    </>
  );
}
