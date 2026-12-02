'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/settings', 'Overview'],
  ['/settings/profile', 'Profile & filters'],
  ['/settings/keys', 'AI keys'],
  ['/settings/connections', 'Google & Telegram'],
  ['/settings/account', 'Account'],
] as const;

/** Desktop sidebar, like GitHub's or Vercel's settings. Phones use the overview list instead. */
export function SettingsNav() {
  const path = usePathname();
  return (
    <nav aria-label="Settings" className="hidden md:block">
      <ul className="sticky top-8 flex flex-col gap-0.5">
        {LINKS.map(([href, label]) => {
          const current = path === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                  current
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
