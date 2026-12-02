'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Cross } from '@/components/icons';
import { saveProfile } from './actions';

type Values = {
  profileText: string;
  keywords: string[];
  excludeTerms: string[];
  minScore: number;
};
type Errors = Partial<Record<keyof Values, string[]>>;

function Errs({ id, errs }: { id: string; errs?: string[] }) {
  return (
    <p id={id} role="alert" aria-live="polite" className="text-danger text-sm">
      {errs?.join(' ')}
    </p>
  );
}

// Shown as the empty textarea's placeholder: a filled-in version of the template, so people see the level of detail.
const EXAMPLE_PROFILE =
  "e.g. I'm a 3rd-year BSIT student at PUP Manila. Skills: React, Next.js, TypeScript, Python. Projects: an inventory web app for our student org, a Python script that tracks bus schedules. Available 20 hours/week, weekday evenings and weekends (PH time). Looking for: remote part-time or internship roles in web development. Minimum pay: $4/hour. Not interested in: cold calling, data entry, sales.";

const KEYWORD_EXAMPLES = [
  'react',
  'web developer',
  'python',
  'wordpress',
  'flutter',
  'data analyst',
];
const EXCLUDE_EXAMPLES = [
  'cold call',
  'sales agent',
  'telemarket',
  'appointment setter',
  'data entry',
  'customer service',
];

function Chips({
  id,
  label,
  hint,
  max,
  value,
  onChange,
  errs,
  placeholder,
  examples,
}: {
  id: string;
  label: string;
  hint?: string;
  max: number;
  value: string[];
  onChange: (v: string[]) => void;
  errs?: string[];
  placeholder: string;
  examples: string[];
}) {
  const [draft, setDraft] = useState('');
  // Server normalises (trim, lowercase, dedupe); this only avoids visible duplicates.
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  function addTerm(raw: string) {
    const t = norm(raw);
    if (t && !value.includes(t) && value.length < max) onChange([...value, t]);
  }
  function add() {
    addTerm(draft);
    setDraft('');
  }
  const unused = examples.filter((x) => !value.includes(norm(x)));
  return (
    <div className="mt-6 flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-muted text-sm">
          {hint}
        </p>
      )}
      <ul className="flex flex-wrap gap-2" aria-label={`${label}, added`}>
        {value.map((k) => (
          <li
            key={k}
            className="bg-subtle ring-line flex items-center gap-1 rounded-full ring-1 py-1 pr-1 pl-3 text-sm font-medium"
          >
            {k}
            <button
              type="button"
              aria-label={`Remove ${k}`}
              onClick={() => onChange(value.filter((x) => x !== k))}
              className="text-muted hover:bg-line hover:text-ink grid size-6 place-items-center rounded-full transition-colors"
            >
              <Cross />
            </button>
          </li>
        ))}
      </ul>
      <input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !draft && value.length)
            onChange(value.slice(0, -1));
        }}
        onBlur={add}
        disabled={value.length >= max}
        aria-describedby={hint ? `${id}-hint ${id}-err` : `${id}-err`}
        aria-invalid={errs?.length ? true : undefined}
        placeholder={value.length >= max ? `Maximum ${max}` : placeholder}
        className="field"
      />
      {value.length < max && unused.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-muted">Examples:</span>
          {unused.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => addTerm(x)}
              aria-label={`Add ${x}`}
              className="border-line text-muted hover:bg-subtle hover:text-ink rounded-full border border-dashed px-2.5 py-0.5 transition-colors"
            >
              + {x}
            </button>
          ))}
        </div>
      )}
      <Errs id={`${id}-err`} errs={errs} />
    </div>
  );
}

export function ProfileForm({
  initial,
  template,
  next = '/onboarding/sheet',
  submitLabel = 'Save & continue',
}: {
  initial: Values;
  /** The brief's fill-in-the-brackets template, offered on demand (core can't be imported here). */
  template: string;
  next?: string;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const set = <K extends keyof Values>(k: K, x: Values[K]) =>
    setV((p) => ({ ...p, [k]: x }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFailed(false);
    start(async () => {
      let r: Awaited<ReturnType<typeof saveProfile>>;
      try {
        r = await saveProfile(v);
      } catch {
        setFailed(true);
        return;
      }
      if (r.ok) {
        router.push(next);
        router.refresh();
      } else setErrors(r.fieldErrors);
    });
  }

  return (
    <form onSubmit={submit} className="mt-6">
      <label htmlFor="profile-text" className="font-medium">
        About you
      </label>
      <p id="profile-text-hint" className="text-muted mt-1 text-sm">
        In 3–6 sentences: your course and year, skills, 1–3 projects, hours (PH
        time), the roles you want, your minimum pay, and what you don&apos;t
        want. The AI matches every job against this.
      </p>
      <textarea
        id="profile-text"
        value={v.profileText}
        onChange={(e) => set('profileText', e.target.value)}
        rows={10}
        placeholder={EXAMPLE_PROFILE}
        aria-describedby="profile-text-hint profile-text-err"
        aria-invalid={errors.profileText?.length ? true : undefined}
        className="field mt-2 leading-relaxed"
      />
      {!v.profileText.trim() && (
        <button
          type="button"
          onClick={() => set('profileText', template)}
          className="btn-secondary mt-2"
        >
          Start from the template
        </button>
      )}
      <Errs id="profile-text-err" errs={errors.profileText} />

      <Chips
        id="keywords"
        label="Keywords"
        hint="Your first 2 keywords are always searched."
        max={5}
        value={v.keywords}
        onChange={(x) => set('keywords', x)}
        errs={errors.keywords}
        placeholder="e.g. react, then press Enter"
        examples={KEYWORD_EXAMPLES}
      />
      <Chips
        id="exclude"
        label="Hide jobs with these words in the title"
        max={20}
        value={v.excludeTerms}
        onChange={(x) => set('excludeTerms', x)}
        errs={errors.excludeTerms}
        placeholder="e.g. cold call, then press Enter"
        examples={EXCLUDE_EXAMPLES}
      />

      <div className="mt-6 flex flex-col gap-2">
        <label htmlFor="min-score" className="font-medium">
          Minimum score:{' '}
          <output htmlFor="min-score" className="text-primary tabular-nums">
            {v.minScore}
          </output>
        </label>
        <input
          id="min-score"
          type="range"
          min={50}
          max={95}
          step={1}
          value={v.minScore}
          onChange={(e) => set('minScore', Number(e.target.value))}
          aria-describedby="min-score-hint min-score-err"
          className="h-6 w-full cursor-pointer"
        />
        <p id="min-score-hint" className="text-muted text-sm">
          75 = only strong matches get an instant alert. Everything still shows
          in your 8 PM digest.
        </p>
        <Errs id="min-score-err" errs={errors.minScore} />
      </div>

      <p role="alert" aria-live="polite" className="text-danger mt-4 text-sm">
        {failed && "Couldn't save. Try again."}
      </p>
      <button
        type="submit"
        disabled={pending}
        className="btn-primary mt-4 w-full"
      >
        {pending ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}
