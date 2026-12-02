'use client';

import { useState } from 'react';
import { formatInvite, isInviteCode } from '@/lib/inviteCode';

/**
 * Two separate paths, like other invite-only apps: new people join with a
 * code (Google stays disabled until it's complete), returning people sign in
 * without one. The server still decides in both cases.
 */
export function LandingForm({ invite }: { invite: string }) {
  const [code, setCode] = useState(formatInvite(invite));
  const ready = isInviteCode(code);

  return (
    <div className="flex flex-col gap-6">
      <form
        action="/api/auth/google/start"
        className="bg-subtle flex flex-col gap-3 rounded-xl p-4 lg:bg-transparent lg:p-0"
      >
        <h2 className="font-semibold">New here? Join with your invite</h2>
        <label htmlFor="invite" className="text-sm font-medium">
          Invite code
        </label>
        <input
          id="invite"
          name="invite"
          value={code}
          onChange={(e) => setCode(formatInvite(e.target.value))}
          inputMode="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCD-1234"
          aria-describedby="invite-hint"
          aria-invalid={code.length === 9 && !ready ? true : undefined}
          className="field font-mono tracking-widest uppercase"
        />
        <p id="invite-hint" className="text-muted text-sm">
          {ready
            ? 'Code ready. Continue with the Google account you want to use.'
            : 'The 8-character code from the invite link Mark sent you.'}
        </p>
        <button type="submit" disabled={!ready} className="btn-primary w-full">
          Continue with Google
        </button>
      </form>

      <div className="border-line flex flex-col gap-3 px-4 lg:border-t lg:px-0 lg:pt-6">
        <h2 className="font-semibold">Already joined?</h2>
        <a
          href="/api/auth/google/start"
          className="btn-secondary h-12 text-base"
        >
          Sign in with Google
        </a>
      </div>

      <p className="text-muted px-4 text-sm lg:px-0">
        Job Hunter can only see the one spreadsheet it creates for you — not the
        rest of your Drive.
      </p>
    </div>
  );
}
