'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Check } from '@/components/icons';
import { startPollLoop } from '@/lib/poll-loop';
import { pollTelegramLink, startTelegramLink } from './actions';

type Phase = 'idle' | 'waiting' | 'timeout' | 'expired' | 'linked';

const POLL_MS = 3000;
const GIVE_UP_MS = 30 * 60_000;

export function TelegramForm({
  linked,
  continueHref,
}: {
  linked: { username: string | null } | null;
  continueHref: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [username, setUsername] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [starting, setStarting] = useState(false);
  const stopRef = useRef<() => void>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopRef.current?.();
    };
  }, []);

  async function open() {
    if (starting) return;
    stopRef.current?.();
    setError(false);
    setStarting(true);
    // Open a blank tab inside the click so popup blockers allow it.
    const tab = window.open('', '_blank');
    let url: string;
    try {
      ({ url } = await startTelegramLink());
    } catch {
      tab?.close();
      if (mounted.current) {
        setError(true);
        setStarting(false);
      }
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else window.open(url, '_blank', 'noopener');
    if (!mounted.current) return;
    setStarting(false);
    setPhase('waiting');
    stopRef.current = startPollLoop({
      poll: pollTelegramLink,
      intervalMs: POLL_MS,
      maxMs: GIVE_UP_MS,
      onDone: (why, r) => {
        if (!mounted.current) return;
        if (why === 'linked') {
          setUsername(r?.username ?? null);
          setPhase('linked');
          setTimeout(() => {
            if (mounted.current) router.push('/onboarding/done');
          }, 1200);
        } else setPhase(why);
      },
    });
  }

  const primary = 'btn-primary w-full';

  return (
    <div className="mt-6 flex flex-col gap-3">
      <p aria-live="polite" className="min-h-6">
        {phase === 'waiting' && (
          <span className="text-muted inline-flex items-center gap-2">
            <span className="bg-primary size-2 animate-pulse rounded-full motion-reduce:animate-none" />
            Waiting for you in Telegram…
          </span>
        )}
        {phase === 'linked' && (
          <span className="text-success inline-flex items-center gap-2 font-medium">
            <Check /> {username ? `Linked as @${username}` : 'Linked'}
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
      {linked && phase === 'idle' && (
        <>
          <p className="text-success flex items-center gap-2 font-medium">
            <Check />
            {linked.username
              ? `Already linked as @${linked.username}`
              : 'Already linked'}
          </p>
          <Link href={continueHref} className={primary}>
            Continue
          </Link>
        </>
      )}
      {phase !== 'linked' && (
        <button
          type="button"
          onClick={() => void open()}
          disabled={starting}
          // Already linked: Continue is the main action, re-linking is secondary.
          className={
            linked && phase === 'idle'
              ? 'btn-secondary h-12 w-full text-base'
              : primary
          }
        >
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
