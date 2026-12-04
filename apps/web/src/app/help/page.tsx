import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert } from '@/components/icons';
import { env } from '@/lib/env';

export const metadata = { title: 'Setup guide · Job Hunter' };
// Reads the bot username from env at request time; builds have no env.
export const dynamic = 'force-dynamic';

const SECTIONS = [
  ['before', 'Before you start'],
  ['google', '1. Sign in with Google'],
  ['ai-key', '2. Get your two free AI keys'],
  ['profile', '3. Profile and filters'],
  ['sheet', '4. Your tracker sheet'],
  ['telegram', '5. Connect Telegram'],
  ['daily', 'Day to day'],
  ['problems', 'If something stops working'],
] as const;

function Section({
  id,
  children,
}: {
  id: (typeof SECTIONS)[number][0];
  children: ReactNode;
}) {
  const title = SECTIONS.find(([s]) => s === id)![1];
  return (
    <section aria-labelledby={id} className="mt-10 scroll-mt-6">
      <h2 id={id} className="text-xl font-semibold">
        {title}
      </h2>
      <div className="mt-3 flex flex-col gap-3 leading-relaxed">{children}</div>
    </section>
  );
}

const Steps = ({ children }: { children: ReactNode }) => (
  <ol className="flex list-decimal flex-col gap-2 pl-5 marker:font-medium">
    {children}
  </ol>
);

const Tip = ({ children }: { children: ReactNode }) => (
  <p className="bg-warning/10 flex gap-2 rounded-[10px] p-3 text-sm">
    <Alert className="text-warning mt-0.5" />
    <span>{children}</span>
  </p>
);

const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="link">
    {children}
  </a>
);

function Contents() {
  return (
    <nav aria-label="On this page" className="bg-subtle rounded-[10px] p-4">
      <p className="text-muted mb-2 text-xs font-medium">On this page</p>
      <ul className="flex flex-col gap-1.5 text-sm">
        {SECTIONS.map(([id, title]) => (
          <li key={id}>
            <a href={`#${id}`} className="link">
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function SetupGuide() {
  const bot = env().TELEGRAM_BOT_USERNAME;
  return (
    <div className="mx-auto max-w-[600px] px-4 py-8 lg:grid lg:max-w-5xl lg:grid-cols-[220px_1fr] lg:gap-14 lg:py-12">
      <aside className="hidden lg:block">
        <div className="sticky top-8">
          <Contents />
        </div>
      </aside>
      <main className="min-w-0 lg:max-w-[640px]">
        <Link href="/" className="link text-sm">
          Job Hunter
        </Link>
        <h1 className="mt-4 text-3xl font-semibold text-balance">
          Setup guide
        </h1>
        <p className="text-muted mt-2">
          Everything you need to go from an invite link to job matches in your
          Telegram. It takes about 5 minutes.
        </p>

        <div className="mt-6 lg:hidden">
          <Contents />
        </div>

        <Section id="before">
          <p>You need four things:</p>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>Your invite link from Mark (Job Hunter is invite-only).</li>
            <li>
              A Google account, for signing in and for your tracker sheet.
            </li>
            <li>Telegram on your phone, where your matches arrive.</li>
            <li>
              Two free AI keys, one from Groq and one from Gemini. Step 2 shows
              you how to get them.
            </li>
          </ul>
        </Section>

        <Section id="google">
          <Steps>
            <li>
              Open your invite link. Your code is filled in for you. No link?
              Type the code Mark sent you.
            </li>
            <li>Tap Continue with Google and pick your account.</li>
            <li>
              Google asks what Job Hunter may do. Allow everything, including
              the box about Google Drive files.
            </li>
          </Steps>
          <p>
            That Drive permission only covers the one spreadsheet Job Hunter
            creates for you. It can&apos;t see or open anything else in your
            Drive.
          </p>
          <Tip>
            Seeing &ldquo;Google didn&apos;t give offline access&rdquo;? Go
            back, tap Continue with Google again, and tick every box on
            Google&apos;s screen.
          </Tip>
          <p>
            Already have an account? Leave the invite code empty and tap
            Continue with Google.
          </p>
        </Section>

        <Section id="ai-key">
          <p>
            Job Hunter uses your own AI keys to score jobs for you, so it&apos;s
            free and nobody else&apos;s usage affects yours. You need both: a
            Groq key (the main one) and a Gemini key (the backup, used when the
            main one hits its daily limit).
          </p>
          <h3 className="mt-2 font-semibold">1. Groq</h3>
          <Steps>
            <li>
              Open{' '}
              <Ext href="https://console.groq.com/keys">
                console.groq.com/keys
              </Ext>{' '}
              and sign in or create a free account.
            </li>
            <li>
              Tap Create API Key, give it any name (e.g. job hunter), then
              submit.
            </li>
            <li>
              Copy the key right away. Groq shows it only once. If you lose it,
              just make a new one.
            </li>
            <li>
              In Job Hunter, paste it into the Groq key box and tap Test &amp;
              save.
            </li>
          </Steps>
          <h3 className="mt-2 font-semibold">2. Gemini</h3>
          <Steps>
            <li>
              Open{' '}
              <Ext href="https://aistudio.google.com/apikey">
                aistudio.google.com/apikey
              </Ext>{' '}
              and sign in with Google.
            </li>
            <li>
              Tap Create API key. If it asks for a project, let it create one.
            </li>
            <li>Copy the key.</li>
            <li>
              In Job Hunter, paste it into the Gemini key box and tap Test &amp;
              save. Continue unlocks once both keys are saved.
            </li>
          </Steps>
          <p>
            Testing your key is free: it only checks that the key works and uses
            no AI tokens.
          </p>
          <Tip>
            &ldquo;That key didn&apos;t work&rdquo; usually means part of the
            key was missed when copying. Copy it again, or make a new one.
            &ldquo;Rate-limited&rdquo; is fine: the key is saved and works once
            the limit resets.
          </Tip>
        </Section>

        <Section id="profile">
          <p>
            The AI compares every job with what you write here, so be specific.
            Fill in the template&apos;s brackets: your course and year, your
            skills, 1–3 projects, your hours and times (PH time), the kind of
            role you want, your minimum pay, and what you don&apos;t want.
          </p>
          <p>
            <strong>Keywords</strong> (1–5) are what we search OnlineJobs.ph
            for. Short, broad words find more jobs: &ldquo;react&rdquo; or
            &ldquo;web developer&rdquo; beat &ldquo;senior react native
            engineer&rdquo;. Your first 2 keywords are always searched; the rest
            take turns when many people are using the app. Type one, then press
            Enter.
          </p>
          <p>
            <strong>Hide jobs with these words in the title</strong> (up to 20)
            removes jobs you&apos;d never take, like &ldquo;cold call&rdquo; or
            &ldquo;sales agent&rdquo;. Part of a word works:
            &ldquo;telemarket&rdquo; also hides &ldquo;telemarketer&rdquo;.
          </p>
          <p>
            <strong>Minimum score</strong> decides which jobs alert you right
            away. 75 means only strong matches. Lower it if you get too few
            alerts, raise it if you get too many. Every scored job still shows
            in your 8 PM digest.
          </p>
        </Section>

        <Section id="sheet">
          <p>
            Tap Create my sheet. A &ldquo;Job Hunter&rdquo; sheet appears in
            your Google Drive with every scored job, and it updates every few
            minutes.
          </p>
          <Tip>
            Don&apos;t edit the sheet by hand: the next update overwrites it.
            Use the buttons in Telegram to change a job&apos;s status. Sorting
            and filtering are fine.
          </Tip>
        </Section>

        <Section id="telegram">
          <Steps>
            <li>Install Telegram on your phone if you don&apos;t have it.</li>
            <li>Tap Open Telegram. It opens a chat with @{bot}.</li>
            <li>
              Press <strong>Start</strong> at the bottom of the chat. The bot
              replies &ldquo;Linked!&rdquo; and the page moves on by itself.
            </li>
          </Steps>
          <Tip>
            The link works for 30 minutes. If it says &ldquo;Link
            expired&rdquo;, tap New link and press Start again.
          </Tip>
        </Section>

        <Section id="daily">
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              <strong>8 AM</strong>: we check OnlineJobs.ph and score new jobs.
              Strong matches arrive in Telegram soon after. On your first day
              you get your 5 best; after that, every new strong match.
            </li>
            <li>
              <strong>8 PM</strong>: a digest of everything scored that day.
            </li>
            <li>
              <strong>Sunday 6 PM</strong>: a weekly report, with keyword ideas.
            </li>
          </ul>
          <p>
            Each alert has three buttons. <strong>Applied</strong> when you
            apply, <strong>Save</strong> to look at it later,{' '}
            <strong>Skip</strong> if it&apos;s not for you. They update your
            sheet and help you track what you&apos;ve done.
          </p>
          <p>Commands you can send the bot:</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {[
              ['/top', 'your best jobs from the last 7 days'],
              ['/stats', 'counts by status'],
              ['/pause', 'stop alerts (scoring continues)'],
              ['/resume', 'turn alerts back on'],
              ['/settings', 'open your settings'],
              ['/help', 'the command list'],
            ].map(([c, d]) => (
              <div key={c} className="contents">
                <dt className="font-mono font-medium">{c}</dt>
                <dd className="text-muted">{d}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section id="problems">
          <p>
            The bot messages you when something needs fixing. Everything is
            fixed from{' '}
            <Link href="/settings" className="link">
              Settings
            </Link>
            :
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              <strong>Your AI key stopped working</strong>: AI keys → Replace,
              then paste a new key.
            </li>
            <li>
              <strong>Job Hunter lost access to your sheet</strong>: Google →
              Reconnect. Alerts keep working meanwhile.
            </li>
            <li>
              <strong>No messages at all</strong>: if you blocked the bot,
              unblock it and send /start. Or Telegram → Re-link in Settings.
            </li>
            <li>
              <strong>Too many or too few alerts</strong>: change your keywords
              or minimum score under Profile &amp; filters. Changes apply from
              the next morning.
            </li>
          </ul>
          <p>
            Still stuck? Message Mark. He can see whether your setup is working,
            but never your profile, matches or what you applied to. Read more in{' '}
            <Link href="/privacy" className="link">
              Privacy
            </Link>
            .
          </p>
        </Section>
      </main>
    </div>
  );
}
