'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { KeyField } from '../onboarding/key/KeyForm';
import { createUserSheet } from '../onboarding/sheet/actions';
import { deleteAccount, removeLlmKey } from './actions';

type Provider = 'groq' | 'gemini';
const NAME: Record<Provider, string> = { groq: 'Groq', gemini: 'Gemini' };
const secondary =
  'border-line h-10 rounded-[10px] border px-3 text-sm font-medium disabled:opacity-60';

/** One AI key row: saved key with Replace/Remove, or an empty slot with Add. */
export function KeyRow({
  provider,
  priority,
  last4,
  attention,
  onlyKey,
}: {
  provider: Provider;
  priority: 1 | 2;
  last4: string | null;
  attention: boolean;
  onlyKey: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  function remove() {
    setError('');
    start(async () => {
      try {
        const r = await removeLlmKey(priority);
        if (!r.ok) setError("You need at least one key, so this one can't go.");
        router.refresh();
      } catch {
        setError("Couldn't remove that key. Try again.");
      }
    });
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1">
          {NAME[provider]} {last4 ? `••••${last4}` : '—'}
          {priority === 2 && last4 && (
            <span className="text-muted text-sm"> (backup)</span>
          )}
          {attention && (
            <span className="text-warning block text-sm">
              This key stopped working. Replace it.
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setEditing(!editing)}
          aria-expanded={editing}
          className={secondary}
        >
          {last4 ? 'Replace' : 'Add'}
        </button>
        {last4 && (
          <button
            type="button"
            onClick={remove}
            disabled={pending || onlyKey}
            title={onlyKey ? 'Add another key before removing this one.' : ''}
            aria-describedby={onlyKey ? `only-key-${priority}` : undefined}
            className={secondary}
          >
            Remove
          </button>
        )}
      </div>
      {onlyKey && (
        <span id={`only-key-${priority}`} className="sr-only">
          Add another key before removing this one.
        </span>
      )}
      <p role="alert" aria-live="polite" className="text-danger text-sm">
        {error}
      </p>
      {editing && (
        <KeyField
          provider={provider}
          priority={priority}
          onSaved={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      )}
    </li>
  );
}

export function CreateSheetButton() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError('');
            try {
              const r = await createUserSheet();
              if (r.ok) router.refresh();
              else
                setError(
                  r.error === 'reconnect'
                    ? 'Google access expired. Reconnect first.'
                    : "Couldn't create your sheet. Try again.",
                );
            } catch {
              setError("Couldn't create your sheet. Try again.");
            }
          })
        }
        className="bg-primary text-surface h-12 w-full rounded-[10px] font-medium disabled:opacity-60"
      >
        {pending ? 'Creating your sheet…' : 'Create my sheet'}
      </button>
      <p role="alert" aria-live="polite" className="text-danger text-sm">
        {error}
      </p>
    </div>
  );
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border-danger text-danger mt-3 h-12 w-full rounded-[10px] border font-medium"
      >
        Delete my account
      </button>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError('');
        start(async () => {
          // On success the action redirects, so a return means it was refused.
          try {
            const r = await deleteAccount(text);
            if (r.ok) window.location.assign('/?deleted=1');
            else setError('Type DELETE in capitals to confirm.');
          } catch {
            setError("Couldn't delete your account. Try again.");
          }
        });
      }}
      className="mt-3 flex flex-col gap-3"
    >
      <p>
        This removes your keys, profile, matches and Telegram link. Your Google
        Sheet stays in your Drive.
      </p>
      <label htmlFor="confirm-delete" className="font-medium">
        Type DELETE to confirm
      </label>
      <input
        id="confirm-delete"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        aria-describedby="confirm-delete-err"
        className="border-line bg-surface h-12 rounded-[10px] border px-3"
      />
      <p
        id="confirm-delete-err"
        role="alert"
        aria-live="polite"
        className="text-danger text-sm"
      >
        {error}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setText('');
          }}
          className="border-line h-12 flex-1 rounded-[10px] border font-medium"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending || text !== 'DELETE'}
          className="bg-danger text-surface h-12 flex-1 rounded-[10px] font-medium disabled:opacity-60"
        >
          {pending ? 'Deleting…' : 'Delete my account'}
        </button>
      </div>
    </form>
  );
}
