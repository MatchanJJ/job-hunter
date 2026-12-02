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

function Chips({
  id,
  label,
  hint,
  max,
  value,
  onChange,
  errs,
}: {
  id: string;
  label: string;
  hint?: string;
  max: number;
  value: string[];
  onChange: (v: string[]) => void;
  errs?: string[];
}) {
  const [draft, setDraft] = useState('');
  // Server normalises (trim, lowercase, dedupe); this only avoids visible duplicates.
  function add() {
    const t = draft.trim().toLowerCase().replace(/\s+/g, ' ');
    setDraft('');
    if (t && !value.includes(t) && value.length < max) onChange([...value, t]);
  }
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
        placeholder={
          value.length >= max ? `Maximum ${max}` : 'Type, then press Enter'
        }
        className="field"
      />
      <Errs id={`${id}-err`} errs={errs} />
    </div>
  );
}

export function ProfileForm({
  initial,
  next = '/onboarding/sheet',
  submitLabel = 'Save & continue',
}: {
  initial: Values;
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
      <textarea
        id="profile-text"
        value={v.profileText}
        onChange={(e) => set('profileText', e.target.value)}
        rows={10}
        aria-describedby="profile-text-err"
        aria-invalid={errors.profileText?.length ? true : undefined}
        className="field mt-2 leading-relaxed"
      />
      <Errs id="profile-text-err" errs={errors.profileText} />

      <Chips
        id="keywords"
        label="Keywords"
        hint="Your first 2 keywords are always searched."
        max={5}
        value={v.keywords}
        onChange={(x) => set('keywords', x)}
        errs={errors.keywords}
      />
      <Chips
        id="exclude"
        label="Hide jobs with these words in the title"
        max={20}
        value={v.excludeTerms}
        onChange={(x) => set('excludeTerms', x)}
        errs={errors.excludeTerms}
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
