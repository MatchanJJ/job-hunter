import { getSettingsView } from '@jh/db';
import Link from 'next/link';
import { getDb } from '@/lib/db';
import { keySlots } from '@/lib/keySlots';
import { guardStep } from '@/lib/step';
import { KeyRow } from '../SettingsControls';
import { SubpageHeader } from '../ui';

export default async function KeysSettings() {
  const { uid } = await guardStep('settings');
  const { keys } = await getSettingsView(getDb(), uid);
  // Both keys are required; each keeps the slot it's stored in (main = 1, backup = 2).
  const slots = keySlots(keys).sort((a, b) => a.priority - b.priority);
  const status = (p: 1 | 2) => keys.find((k) => k.priority === p)?.status;
  return (
    <>
      <SubpageHeader
        title="AI keys"
        intro="Both keys are required. They score your jobs, and if the main key hits its limit, the backup takes over."
      />
      <ul className="bg-surface divide-line mt-6 divide-y rounded-xl px-4 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.05)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]">
        {slots.map((s) => (
          <KeyRow
            key={s.provider}
            label={s.priority === 1 ? 'Main key' : 'Backup key'}
            provider={s.provider}
            priority={s.priority}
            last4={s.last4}
            attention={status(s.priority) === 'invalid'}
          />
        ))}
      </ul>
      <p className="text-muted mt-4 text-sm">
        Your key is encrypted and only used to score jobs for you. Nobody can
        see it — not even the admin.{' '}
        <Link href="/help#ai-key" className="link">
          How to get a free key
        </Link>
      </p>
    </>
  );
}
