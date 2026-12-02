import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = { title: 'Job Hunter' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The pre-paint script may set data-theme before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-surface text-ink antialiased">
        <ThemeToggle />
        {children}
      </body>
    </html>
  );
}
