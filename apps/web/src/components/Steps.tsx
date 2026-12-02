/** Onboarding progress: the brief's "Step N of 4" label, plus a bar that shows the same thing at a glance. */
export function Steps({ step }: { step: 1 | 2 | 3 | 4 }) {
  return (
    <div>
      <p className="text-muted text-sm">Step {step} of 4</p>
      <div aria-hidden className="mt-2 grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((n) => (
          <span
            key={n}
            className={`h-1 rounded-full ${n <= step ? 'bg-primary' : 'bg-line'}`}
          />
        ))}
      </div>
    </div>
  );
}
