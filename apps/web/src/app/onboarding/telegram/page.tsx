import { getSettingsView } from '@jh/db';
import { getDb } from '@/lib/db';
import { telegramContinueHref } from '@/lib/guard';
import { OnboardingShell } from '@/components/OnboardingShell';
import { guardStep } from '@/lib/step';
import { TelegramForm } from './TelegramForm';

export default async function TelegramStep() {
  const { uid, step } = await guardStep('telegram');
  const { telegram } = await getSettingsView(getDb(), uid);
  return (
    <OnboardingShell
      step={4}
      title="Connect Telegram"
      intro={
        <>
          Tap the button, then press <strong>Start</strong> in Telegram.
        </>
      }
    >
      <TelegramForm
        linked={
          telegram.status ? { username: telegram.username ?? null } : null
        }
        continueHref={telegramContinueHref(step)}
      />
    </OnboardingShell>
  );
}
