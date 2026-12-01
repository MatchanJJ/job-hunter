import { getOnboardingStep } from '@jh/db';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getDb } from '@/lib/db';
import { settingsRedirect } from '@/lib/guard';
import { requireUser } from '@/lib/session';

export default async function SettingsLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { uid } = await requireUser();
  const to = settingsRedirect(await getOnboardingStep(getDb(), uid));
  if (to) redirect(to);
  return children;
}
