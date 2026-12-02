// Returning users sign in without a code, so the server alone decides.
export function LandingForm({ invite }: { invite: string }) {
  return (
    <form action="/api/auth/google/start" className="mt-8 flex flex-col gap-3">
      <label htmlFor="invite" className="font-medium">
        Invite code
      </label>
      <input
        id="invite"
        name="invite"
        defaultValue={invite}
        maxLength={32}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="ABCD-1234"
        className="field font-mono tracking-wide uppercase"
      />
      <button type="submit" className="btn-primary mt-1 w-full">
        Continue with Google
      </button>
      <p className="text-muted text-sm">
        Job Hunter can only see the one spreadsheet it creates for you — not the
        rest of your Drive.
      </p>
    </form>
  );
}
