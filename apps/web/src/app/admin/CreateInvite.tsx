'use client';

import { useState, useTransition } from 'react';
import { Check } from '@/components/icons';
import { createInviteCode } from './actions';

export function CreateInvite({ appUrl }: { appUrl: string }) {
  const [days, setDays] = useState('7');
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const link = code ? `${appUrl}/?invite=${code}` : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copy failed. Select the link and copy it by hand.');
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-medium" htmlFor="expiry">
          New invite, expires
        </label>
        <select
          id="expiry"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="btn-secondary px-2"
        >
          <option value="1">in 1 day</option>
          <option value="7">in 7 days</option>
          <option value="30">in 30 days</option>
          <option value="">never</option>
        </select>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError('');
              setCopied(false);
              try {
                setCode(await createInviteCode(days ? Number(days) : null));
              } catch {
                setError("Couldn't create a code. Try again.");
              }
            })
          }
          className="btn-primary h-10 text-sm"
        >
          {pending ? 'Creating…' : 'Create invite'}
        </button>
      </div>
      <p role="alert" aria-live="polite" className="text-danger mt-2 text-sm">
        {error}
      </p>
      {code && (
        <div
          aria-live="polite"
          className="bg-subtle mt-2 flex flex-col gap-2 rounded-[10px] p-3"
        >
          <p className="text-sm">
            Code <span className="font-mono font-semibold">{code}</span>. Send
            this link; the code fills itself in:
          </p>
          <div className="flex gap-2">
            <input
              readOnly
              aria-label="Invite link"
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              className="field h-10 min-h-0 py-0 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => void copy()}
              className="btn-secondary w-28 shrink-0"
            >
              {copied ? (
                <span className="text-success inline-flex items-center gap-1">
                  <Check /> Copied
                </span>
              ) : (
                'Copy link'
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
