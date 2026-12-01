'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { pollTelegramLink, startTelegramLink } from './actions';

type Phase = 'idle' | 'waiting' | 'timeout' | 'expired' | 'linked';

const POLL_MS = 3000;
const GIVE_UP_MS = 30 * 60_000;

export function TelegramForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [username, setUsername] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  useEffect(() => () => clearInterval(timer.current), []);

  async function open() {
    clearInterval(timer.current);
    setError(false);
    // Open synchronously-ish: a blank tab first keeps popup blockers happy.
    const tab = window.open('', '_blank');
    let url: string;
    try {
      ({ url } = await startTelegramLink());
    } catch {
      tab?.close();
      setError(true);
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else window.open(url, '_blank', 'noopener');
    setPhase('waiting');
    const started = Date.now();
    timer.current = setInterval(() => void tick(), POLL_MS);
    async function tick() {
      if (Date.now() - started >= GIVE_UP_MS) {
        clearInterval(timer.current);
        setPhase('timeout');
        return;
      }
      try {
        const r = await pollTelegramLink();
        if (r.linked) {
          clearInterval(timer.current);
          setUsername(r.username);
          setPhase('linked');
          setTimeout(() => router.push('/onboarding/done'), 1200);
        } else if (r.expired) {
          clearInterval(timer.current);
          setPhase('expired');
        }
      } catch {
        // transient failure: keep polling
      }
    }
  }

  const primary =
    'bg-primary text-surface inline-flex h-12 w-full items-center justify-center rounded-[10px] font-medium';

  return (
    <div className="mt-6 flex flex-col gap-3">
      <p aria-live="polite" className="min-h-6">
        {phase === 'waiting' && (
          <span className="text-muted">Waiting for you in Telegram…</span>
        )}
        {phase === 'linked' && (
          <span className="text-success font-medium">
            ✓ {username ? `Linked as @${username}` : 'Linked'}
          </span>
        )}
        {phase === 'timeout' && (
          <span className="text-danger">
            Didn&apos;t see you in Telegram yet.
          </span>
        )}
        {phase === 'expired' && (
          <span className="text-danger">Link expired</span>
        )}
        {error && (
          <span className="text-danger">
            Couldn&apos;t start the link. Try again.
          </span>
        )}
      </p>
      {phase !== 'linked' && (
        <button type="button" onClick={() => void open()} className={primary}>
          {phase === 'timeout'
            ? 'Try again'
            : phase === 'expired'
              ? 'New link'
              : 'Open Telegram'}
        </button>
      )}
    </div>
  );
}
