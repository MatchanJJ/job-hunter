'use client';

import { useState } from 'react';

export function LandingForm({ invite }: { invite: string }) {
  const [msg, setMsg] = useState('');
  return (
    <form
      action="/api/auth/google/start"
      className="mt-8 flex flex-col gap-3"
      onSubmit={(e) => {
        // The server still gates; this only saves a round trip to Google.
        if (!new FormData(e.currentTarget).get('invite')?.toString().trim()) {
          e.preventDefault();
          setMsg('Job Hunter is invite-only. Ask Mark for an invite code.');
        }
      }}
    >
      <label htmlFor="invite" className="font-medium">
        Invite code
      </label>
      <input
        id="invite"
        name="invite"
        defaultValue={invite}
        maxLength={32}
        autoComplete="off"
        className="border-line bg-surface h-12 rounded-[10px] border px-3"
      />
      <p role="alert" aria-live="polite" className="text-danger text-sm">
        {msg}
      </p>
      <button
        type="submit"
        className="bg-primary h-12 w-full rounded-[10px] font-medium text-white"
      >
        Continue with Google
      </button>
      <p className="text-muted text-sm">
        Job Hunter can only see the one spreadsheet it creates for you — not the
        rest of your Drive.
      </p>
    </form>
  );
}
