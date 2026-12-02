import type { ReactNode } from 'react';
import { SettingsNav } from './SettingsNav';

// Navigation only: every page under /settings runs its own guard (layouts don't re-run on soft navigation).
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[480px] px-4 py-8 md:grid md:max-w-5xl md:grid-cols-[200px_1fr] md:gap-10 md:py-12">
      <SettingsNav />
      <main className="min-w-0 md:max-w-[720px]">{children}</main>
    </div>
  );
}
