import { getAccountBasics, getSettingsView } from '@jh/db';
import { Alert } from '@/components/icons';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { setPaused } from './actions';
import { sections } from './status';
import { Group, LinkRow, Row } from './ui';

export default async function Settings() {
  const { uid } = await guardStep('settings');
  const [v, me] = await Promise.all([
    getSettingsView(getDb(), uid),
    getAccountBasics(getDb(), uid),
  ]);
  const s = sections(v);
  const attention = Object.values(s).filter(
    (x) => x.status === 'attention',
  ).length;

  return (
    <>
      <h1 className="text-2xl font-semibold">Settings</h1>
      <p className="text-muted mt-1 truncate">Signed in as {me?.email}</p>

      {attention > 0 && (
        <p
          role="status"
          className="bg-warning/12 mt-6 flex items-start gap-2 rounded-xl px-4 py-3 text-sm"
        >
          <Alert className="text-warning mt-0.5" />
          <span>
            {attention === 1
              ? '1 thing needs your attention.'
              : `${attention} things need your attention.`}{' '}
            Open the marked item below to fix it.
          </span>
        </p>
      )}

      <Group title="Your setup">
        <LinkRow
          href="/settings/profile"
          title="Profile & filters"
          {...s.profile}
        />
        <LinkRow href="/settings/keys" title="AI keys" {...s.keys} />
        <LinkRow
          href="/settings/connections#google"
          title="Google Sheet"
          {...s.google}
        />
        <LinkRow
          href="/settings/connections#telegram"
          title="Telegram"
          {...s.telegram}
        />
      </Group>

      <div className="lg:grid lg:grid-cols-2 lg:gap-6">
        <Group title="Alerts">
          <Row
            title="Instant alerts"
            summary={
              v.alertsPaused
                ? 'Paused. Your sheet still updates.'
                : 'Strong matches after the 8 AM run · digest at 8 PM'
            }
          >
            <form action={setPaused.bind(null, !v.alertsPaused)}>
              <button
                type="submit"
                role="switch"
                aria-checked={!v.alertsPaused}
                aria-label="Instant alerts"
                className={`relative h-7 w-12 rounded-full transition-colors ${
                  v.alertsPaused ? 'bg-line' : 'bg-primary'
                }`}
              >
                <span
                  className={`bg-surface absolute top-1 size-5 rounded-full shadow transition-[left] ${
                    v.alertsPaused ? 'left-1' : 'left-6'
                  }`}
                />
              </button>
            </form>
          </Row>
        </Group>

        <Group title="More">
          <LinkRow
            href="/settings/account"
            title="Account"
            summary="Sign out or delete your account"
          />
          {me?.role === 'admin' && (
            <LinkRow
              href="/admin"
              title="Admin"
              summary="Invites, users and runs"
            />
          )}
          <LinkRow
            href="/help"
            title="Setup guide"
            summary="How alerts, buttons and commands work"
          />
          <LinkRow
            href="/privacy"
            title="Privacy"
            summary="What we store and who can see it"
          />
        </Group>
      </div>
    </>
  );
}
