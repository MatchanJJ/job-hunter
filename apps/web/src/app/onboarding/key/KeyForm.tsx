'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Check } from '@/components/icons';
import { KEY_GUIDE, WhatIsAKey } from '@/components/KeyGuide';
import type { KeySlot } from '@/lib/keySlots';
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
            ? `That key didn't work. Copy it again from ${NAME[provider]}.${provider === 'gemini' ? ' Just made it? Wait a minute, then try again.' : ''}`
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

/** Both keys are required (Groq and Gemini); Continue unlocks once both are saved and tested. */
export function KeyForm({ slots }: { slots: KeySlot[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState<Record<Provider, SavedKey | null>>({
    groq: null,
    gemini: null,
  });
  const done = (p: Provider) =>
    !!saved[p] || !!slots.find((s) => s.provider === p)?.last4;
  const missing = (['groq', 'gemini'] as const).filter((p) => !done(p));
  const ready = missing.length === 0;

  return (
    <>
      <div className="bg-subtle mt-6 rounded-[10px] p-4 text-sm leading-relaxed">
        <p className="mb-1 font-semibold">What is an AI key?</p>
        <WhatIsAKey />
      </div>
      <ol className="mt-6 flex flex-col gap-6">
        {slots.map((s, i) => {
          const fresh = saved[s.provider];
          const Guide = KEY_GUIDE[s.provider];
          return (
            <li key={s.provider} className="border-line rounded-xl border p-4">
              <p className="flex items-center gap-2 font-semibold">
                <span className="bg-ink text-surface grid size-6 place-items-center rounded-full text-xs">
                  {i + 1}
                </span>
                {NAME[s.provider]} key
                {s.provider === 'groq' && (
                  <span className="bg-primary/12 text-primary rounded-full px-1.5 py-0.5 text-xs font-medium">
                    easiest
                  </span>
                )}
              </p>
              {fresh ? (
                <Saved {...fresh} />
              ) : s.last4 ? (
                <Saved last4={s.last4} rateLimited={false} />
              ) : (
                <>
                  {/* Only the next missing key's guide starts open. */}
                  <details
                    open={s.provider === missing[0]}
                    className="border-line mt-4 rounded-[10px] border p-3"
                  >
                    <summary className="cursor-pointer font-medium">
                      How to get your {NAME[s.provider]} key, step by step
                    </summary>
                    <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed">
                      <Guide />
                    </div>
                  </details>
                  <KeyField
                    provider={s.provider}
                    priority={s.priority}
                    onSaved={(r) =>
                      setSaved((p) => ({ ...p, [s.provider]: r }))
                    }
                  />
                </>
              )}
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="text-muted mt-8 text-sm">
        {ready
          ? 'Both keys saved.'
          : `To continue, save your ${missing.map((p) => NAME[p]).join(' and ')} key${missing.length > 1 ? 's' : ''}. Both are required: if one hits its daily limit, the other takes over.`}
      </p>
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          router.push('/onboarding/profile');
          router.refresh();
        }}
        className="btn-primary mt-3 w-full"
      >
        Continue
      </button>
    </>
  );
}
