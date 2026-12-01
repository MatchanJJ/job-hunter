import { getOnboardingStep } from '@jh/db';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getDb } from '@/lib/db';
import { onboardingRedirect } from '@/lib/guard';
import { requireUser } from '@/lib/session';

export default async function OnboardingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { uid } = await requireUser();
  const path = (await headers()).get('x-pathname') ?? '';
  const to = onboardingRedirect(
    await getOnboardingStep(getDb(), uid),
    path.split('/')[2] ?? '',
  );
  if (to) redirect(to);
  return children;
}
