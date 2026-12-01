// Placeholder landing; the real one is Task 29.
const ERRORS: Record<string, string> = {
  invite: "That invite code doesn't work. Check it or ask for a new one.",
  cancelled: 'Google sign-in was cancelled.',
  disabled: 'This account has been switched off. Ask Mark if that seems wrong.',
  no_refresh:
    "Google didn't give offline access — please try again and tick all boxes.",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; invite?: string }>;
}) {
  const { error, invite } = await searchParams;
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-2xl font-semibold">Job Hunter</h1>
      {error && ERRORS[error] && (
        <p role="alert" className="mt-4 text-red-700">
          {ERRORS[error]}
        </p>
      )}
      <form
        action="/api/auth/google/start"
        className="mt-6 flex flex-col gap-3"
      >
        <label htmlFor="invite">Invite code</label>
        <input
          id="invite"
          name="invite"
          defaultValue={invite}
          className="rounded border p-2"
        />
        <button type="submit" className="rounded bg-neutral-900 p-2 text-white">
          Continue with Google
        </button>
      </form>
    </main>
  );
}
