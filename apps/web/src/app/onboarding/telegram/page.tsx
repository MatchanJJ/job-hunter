import { guardStep } from '@/lib/step';
import { TelegramForm } from './TelegramForm';

export default async function TelegramStep() {
  await guardStep('telegram');
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <p className="text-muted text-sm">Step 4 of 4</p>
      <h1 className="mt-1 text-2xl font-semibold">Connect Telegram</h1>
      <p className="text-muted mt-2">
        Tap the button, then press <strong>Start</strong> in Telegram.
      </p>
      <TelegramForm />
    </main>
  );
}
