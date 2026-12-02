/**
 * What an alert looks like in Telegram, using DESIGN-BRIEF §6's example
 * message. Labelled as an example: it's illustrative, not someone's data.
 */
export function AlertPreview() {
  return (
    <figure className="w-full max-w-sm">
      <div className="bg-surface rounded-2xl rounded-bl-md p-4 text-sm leading-relaxed shadow-[0_1px_2px_rgb(15_23_42/0.08),0_12px_32px_rgb(15_23_42/0.10)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]">
        <p className="font-semibold">Web Developer (React)</p>
        <p>⭐ 82 · strong</p>
        <p>Part Time · $600/month · 20 h/wk</p>
        <p className="text-muted">
          Matches React, Next.js; asks for 2 yrs experience.
        </p>
        <p>⚠️ Red flags: unpaid trial</p>
        <p className="text-primary underline underline-offset-2">
          Open listing
        </p>
        <div aria-hidden className="mt-3 grid grid-cols-3 gap-1.5">
          {['Applied', 'Save', 'Skip'].map((b) => (
            <span
              key={b}
              className="bg-subtle text-primary rounded-lg py-1.5 text-center text-xs font-medium"
            >
              {b}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="text-muted mt-2 text-xs">
        Example alert in Telegram
      </figcaption>
    </figure>
  );
}
