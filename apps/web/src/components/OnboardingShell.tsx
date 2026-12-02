import type { ReactNode } from 'react';
import { Check } from './icons';
import { Steps } from './Steps';

const STEPS = [
  ['AI key', 'Scores jobs for you, free'],
  ['Profile & filters', 'What a good match looks like'],
  ['Tracker sheet', 'Every job, in your Drive'],
  ['Telegram', 'Where matches arrive'],
] as const;

/**
 * Phones: the compact "Step N of 4" bar above the form.
 * Wider screens: a step rail beside the form, so the whole path is visible.
 */
export function OnboardingShell({
  step,
  title,
  intro,
  children,
}: {
  step: 1 | 2 | 3 | 4;
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[480px] px-4 py-8 md:grid md:max-w-4xl md:grid-cols-[240px_1fr] md:gap-12 md:py-14">
      <aside aria-label="Setup steps" className="hidden md:block">
        <p className="flex items-center gap-2 font-semibold">
          <img src="/icon.svg" alt="" width={24} height={24} />
          Job Hunter
        </p>
        <ol className="mt-8 flex flex-col gap-1">
          {STEPS.map(([name, note], i) => {
            const n = i + 1;
            const state = n < step ? 'done' : n === step ? 'current' : 'next';
            return (
              <li
                key={name}
                aria-current={state === 'current' ? 'step' : undefined}
                className={`flex gap-3 rounded-lg p-2 ${state === 'current' ? 'bg-primary/8' : ''}`}
              >
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                    state === 'next'
                      ? 'border-line text-muted border'
                      : 'bg-primary text-surface'
                  }`}
                >
                  {state === 'done' ? <Check /> : n}
                </span>
                <span>
                  <span
                    className={`block text-sm font-medium ${state === 'next' ? 'text-muted' : ''}`}
                  >
                    {name}
                  </span>
                  <span className="text-muted block text-xs">{note}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </aside>
      <main className="min-w-0 md:max-w-[520px]">
        <div className="md:hidden">
          <Steps step={step} />
        </div>
        <h1 className="mt-6 text-2xl font-semibold text-balance md:mt-0 md:text-3xl">
          {title}
        </h1>
        <p className="text-muted mt-2">{intro}</p>
        {children}
      </main>
    </div>
  );
}
