import { getSettingsView } from '@jh/db';
import Link from 'next/link';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { KeyRow } from '../SettingsControls';
import { SubpageHeader } from '../ui';

export default async function KeysSettings() {
  const { uid } = await guardStep('settings');
  const { keys } = await getSettingsView(getDb(), uid);
  const [k1, k2] = keys;
  const other = k1?.provider === 'gemini' ? 'groq' : 'gemini';
  return (
    <>
      <SubpageHeader
        title="AI keys"
        intro="Your own free keys score your jobs. If the main key hits its limit, the backup takes over."
      />
      <ul className="bg-surface divide-line mt-6 divide-y rounded-xl px-4 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_4px_14px_rgb(15_23_42/0.05)] dark:shadow-none dark:ring-1 dark:ring-[var(--line)]">
        <KeyRow
          label="Main key"
          provider={k1?.provider ?? 'groq'}
          priority={1}
          last4={k1?.last4 ?? null}
          attention={k1?.status === 'invalid'}
          onlyKey={!k2}
        />
        {k1 && (
          <KeyRow
            label="Backup key"
            provider={k2?.provider ?? other}
            priority={2}
            last4={k2?.last4 ?? null}
            attention={k2?.status === 'invalid'}
            onlyKey={false}
          />
        )}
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
