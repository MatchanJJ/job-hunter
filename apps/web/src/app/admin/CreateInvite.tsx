'use client';

import { useState, useTransition } from 'react';
import { createInviteCode } from './actions';

export function CreateInvite({ appUrl }: { appUrl: string }) {
  const [days, setDays] = useState('7');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm" htmlFor="expiry">
          Expires
        </label>
        <select
          id="expiry"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="border-line h-10 rounded-[10px] border px-2 text-sm"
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
              try {
                setCode(await createInviteCode(days ? Number(days) : null));
              } catch {
                setError('Could not create a code.');
              }
            })
          }
          className="border-line h-10 rounded-[10px] border px-3 text-sm font-medium disabled:opacity-60"
        >
          Create code
        </button>
      </div>
      {error && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {error}
        </p>
      )}
      {code && (
        <p className="mt-3 text-sm" aria-live="polite">
          New code <span className="font-mono font-semibold">{code}</span>
          <br />
          <input
            readOnly
            aria-label="Invite link"
            value={`${appUrl}/?invite=${code}`}
            onFocus={(e) => e.currentTarget.select()}
            className="border-line mt-1 w-full rounded-[10px] border px-2 py-2 font-mono text-xs"
          />
        </p>
      )}
    </div>
  );
}
