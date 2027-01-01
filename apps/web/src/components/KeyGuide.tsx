import type { ReactNode } from 'react';
import { Alert } from './icons';

export const Steps = ({ children }: { children: ReactNode }) => (
  <ol className="flex list-decimal flex-col gap-2 pl-5 marker:font-medium">
    {children}
  </ol>
);

export const Tip = ({ children }: { children: ReactNode }) => (
  <p className="bg-warning/10 flex gap-2 rounded-[10px] p-3 text-sm">
    <Alert className="text-warning mt-0.5" />
    <span>{children}</span>
  </p>
);

const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="link">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

const Problems = ({ items }: { items: [string, ReactNode][] }) => (
  <details>
    <summary className="cursor-pointer font-medium">
      Stuck? Common problems and fixes
    </summary>
    <dl className="mt-3 flex flex-col gap-3">
      {items.map(([problem, fix]) => (
        <div key={problem}>
          <dt className="font-medium">{problem}</dt>
          <dd className="text-muted">{fix}</dd>
        </div>
      ))}
    </dl>
  </details>
);

export const WhatIsAKey = () => (
  <p>
    An AI key is a long password that lets Job Hunter use an AI service for you.
    You make it once on the service&apos;s website, copy it, and paste it into
    Job Hunter. You don&apos;t need to code or buy anything, but both services
    require you to be 18 or older. Treat a key like a password: never send it to
    anyone.
  </p>
);

function GroqGuide() {
  return (
    <>
      <Steps>
        <li>
          Open{' '}
          <Ext href="https://console.groq.com/keys">console.groq.com/keys</Ext>.
          It opens in a new tab, so keep this one open. Check the spelling: it
          ends in <strong>q</strong>. Grok with a k is a different company.
        </li>
        <li>
          You&apos;ll see &ldquo;Create an account or login to access this
          page&rdquo;. The quickest choice is{' '}
          <strong>Continue with Google</strong>, then pick your Google account.
          New here? This also creates your account.
        </li>
        <li>
          No Google? Choose <strong>Continue with email</strong>, type your
          email, and follow the message Groq sends you. Ignore{' '}
          <strong>Continue with SSO</strong>; that&apos;s for companies.
        </li>
        <li>
          If Groq asks a few welcome questions, answer them or skip them. When
          you&apos;re in, find <strong>API Keys</strong> in the menu. If you
          can&apos;t see it, open the link in step 1 again.
        </li>
        <li>
          Press <strong>Create API Key</strong>.
        </li>
        <li>
          Type any name, like <strong>job hunter</strong>. If it asks when the
          key should expire, choose no expiration. If it asks you to confirm
          you&apos;re human, do that, then confirm to create the key.
        </li>
        <li>
          Your key appears: a long line of letters and numbers starting with{' '}
          <span className="font-mono">gsk_</span>. Press <strong>Copy</strong>{' '}
          before you close the box, because Groq shows the full key only once.
        </li>
        <li>
          Come back to Job Hunter and paste it into the{' '}
          <strong>Groq key</strong> box. On a computer press Ctrl+V (Cmd+V on a
          Mac). On a phone, press and hold the box, then tap Paste.
        </li>
        <li>
          Press <strong>Test &amp; save</strong>. A green &ldquo;Saved&rdquo;
          means this key is done.
        </li>
      </Steps>
      <Problems
        items={[
          [
            'I closed the box before copying',
            'That key can’t be shown again. Press Create API Key and make another. You can delete the old one.',
          ],
          [
            'The list shows my key with dots or stars in it',
            'That’s only a preview and won’t work here. Make a new key and use the Copy button.',
          ],
          [
            'It says “That key didn’t work”',
            'Part of the key was probably missed. Clear the box, copy the whole key again with the Copy button, and paste it. Still no? Make a new key.',
          ],
          [
            'The email from Groq didn’t arrive',
            'Check your spam folder, wait a few minutes, or use Continue with Google instead.',
          ],
          [
            'It asks me to upgrade or add a card',
            'You don’t need the paid plan. Leave that page and open the link in step 1 again.',
          ],
          [
            'The Create API Key button is missing or greyed out',
            'You may be in someone else’s team, where only owners and developers can make keys. Sign in with your own personal account.',
          ],
          [
            'It says I’m not old enough',
            'Groq only allows people 18 or older.',
          ],
        ]}
      />
    </>
  );
}

function GeminiGuide() {
  return (
    <>
      <Steps>
        <li>
          Open{' '}
          <Ext href="https://aistudio.google.com/apikey">
            aistudio.google.com/apikey
          </Ext>
          . This is Google AI Studio, the Google website where Gemini keys are
          made. It opens in a new tab, so keep this one open.
        </li>
        <li>
          Sign in with your Google account. Use a personal Gmail, because school
          and work accounts can be blocked.
        </li>
        <li>
          The first time, Google shows its terms. Accept them to continue. You
          should land on a page called <strong>API Keys</strong>. If not, open
          the link in step 1 again.
        </li>
        <li>
          Look at the list. Google usually makes a first key for new users. If
          one is there, skip to step 7.
        </li>
        <li>
          No key in the list? Press <strong>Create API key</strong>.
        </li>
        <li>
          If it asks for a name, type <strong>job hunter</strong>. If it asks
          for a project, pick the one it offers, or choose to create a new one.
          A project is just a folder for your key. Confirm to create the key.
        </li>
        <li>
          Press the <strong>copy</strong> button next to the key. Don&apos;t
          copy the shortened version in the list by hand, because part of it is
          hidden.
        </li>
        <li>
          Come back to Job Hunter and paste it into the{' '}
          <strong>Gemini key</strong> box. On a computer press Ctrl+V (Cmd+V on
          a Mac). On a phone, press and hold the box, then tap Paste.
        </li>
        <li>
          Press <strong>Test &amp; save</strong>. A green &ldquo;Saved&rdquo;
          means this key is done.
        </li>
      </Steps>
      <Problems
        items={[
          [
            'It says “That key didn’t work”',
            'A brand-new Gemini key can take a minute to switch on. Wait a minute and press Test & save again. Still no? Copy the key again with the copy button, or make a new one.',
          ],
          [
            '“You do not have access to Google AI Studio”',
            'Your school or work has turned it off. Sign out and use a personal Gmail.',
          ],
          [
            '“403 Access Restricted”, or it keeps using the wrong account',
            'Turn off your VPN if you use one. Then open the link in a private (incognito) window and sign in with only your personal Gmail.',
          ],
          [
            'It sends me to a page about age',
            'Google AI Studio is only for people 18 or older. If you are 18+, Google may need you to confirm your age on your Google account first.',
          ],
          [
            '“Verification needed”',
            <>
              Open{' '}
              <Ext href="https://aistudio.google.com/projects">
                aistudio.google.com/projects
              </Ext>{' '}
              on a computer, press Verify project, then Verify device, and scan
              the QR code with your phone&apos;s camera. It&apos;s free and
              doesn&apos;t ask for your phone number.
            </>,
          ],
          [
            '“You do not have permission to create a key in this project”',
            'That project belongs to someone else. Pick or create a different project, or sign in with your personal Gmail.',
          ],
          [
            'It asks me to set up billing',
            'You don’t need it. Skip it and use the free tier.',
          ],
        ]}
      />
    </>
  );
}

/** Used by both the onboarding key step and /help, so the two can't drift apart. */
export const KEY_GUIDE = { groq: GroqGuide, gemini: GeminiGuide };
