import { getAccountBasics } from '@jh/db';
import { getDb } from '@/lib/db';
import { guardStep } from '@/lib/step';
import { DeleteAccount } from '../SettingsControls';
import { Group, Row, SubpageHeader } from '../ui';

export default async function AccountSettings() {
  const { uid } = await guardStep('settings');
  const me = await getAccountBasics(getDb(), uid);
  return (
    <>
      <SubpageHeader title="Account" />
      <Group>
        <Row title={me?.name ?? 'Your account'} summary={me?.email}>
          <form action="/api/auth/signout" method="post">
            <button type="submit" className="btn-secondary">
              Sign out
            </button>
          </form>
        </Row>
      </Group>

      <section aria-labelledby="danger-h" className="mt-10">
        <h2 id="danger-h" className="text-danger text-sm font-medium">
          Danger zone
        </h2>
        <div className="border-danger/30 mt-2 rounded-xl border p-4">
          <DeleteAccount />
        </div>
      </section>
    </>
  );
}
