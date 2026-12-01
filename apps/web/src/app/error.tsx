'use client';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted mt-2">
        We couldn&apos;t load this page. Check your connection and try again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="bg-primary text-surface mt-6 h-12 w-full rounded-[10px] font-medium"
      >
        Try again
      </button>
    </main>
  );
}
