import {
  decryptSecret,
  escapeHtml,
  GoogleAuthError,
  googleErrorStatus,
  SecretDecryptError,
  toSheetRow,
  type Logger,
  type refreshAccessToken,
  type SheetsClient,
} from '@jh/core';
import {
  clearGoogleSheet,
  hasSheetRows,
  listSheetSyncUsers,
  listUnsyncedRows,
  markSynced,
  setGoogleStatus,
  type Db,
} from '@jh/db';
import { manilaDayStart, type Notifier } from '../lib/notify';

export type SheetSyncDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  google: {
    clientId: string;
    clientSecret: string;
    refresh: typeof refreshAccessToken;
    client: (token: string) => SheetsClient;
  };
  notifier: Pick<Notifier, 'notify' | 'notifyAdmins'>;
  log: Logger;
  appUrl: string;
  /** alert key -> Manila day start (ms) it last fired; owned by the caller so it outlives a run. */
  alerted: Map<string, number>;
  now?: () => number;
};

class SheetGone extends Error {}

/** TRD §7.6: push each user's changed rows to their sheet; one user's failure never stops the rest. */
export async function runSheetSync(
  deps: SheetSyncDeps,
): Promise<{ users: number; rows: number; failed: number }> {
  const { db, log, google } = deps;
  const settings = `${escapeHtml(deps.appUrl)}/settings`;
  const list = await listSheetSyncUsers(db);
  let synced = 0;
  let decryptFailed = 0;
  let failed = 0;
  const today = manilaDayStart(new Date((deps.now ?? Date.now)())).getTime();
  const alertDaily = async (key: string, text: string) => {
    if (deps.alerted.get(key) === today) return;
    deps.alerted.set(key, today);
    await deps.notifier.notifyAdmins(text);
  };

  for (const u of list) {
    try {
      const rows = await listUnsyncedRows(db, u.userId);
      if (!rows.length) continue;
      let refreshToken: string;
      try {
        refreshToken = decryptSecret(
          u.refreshTokenEnc,
          u.keyVersion,
          deps.keyring,
        );
      } catch (e) {
        if (!(e instanceof SecretDecryptError)) throw e;
        // Config problem (keyring typo/rotation), not a revoked token: skip, leave status alone.
        decryptFailed++;
        log.error({ userId: u.userId }, 'google token decrypt failed');
        continue;
      }
      const token = await google.refresh(
        refreshToken,
        google.clientId,
        google.clientSecret,
      );
      const client = google.client(token);
      const write = async (fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (e) {
          const status = googleErrorStatus(e);
          // Only 400/403 can mean "no such file" besides 404; 429/5xx are transient.
          const gone =
            status === 404 ||
            ((status === 400 || status === 403) &&
              !(await client.exists(u.sheetId).catch(() => true)));
          throw gone ? new SheetGone() : e;
        }
      };

      const written = rows.filter((r) => r.sheetRow !== null);
      const toAppend = rows.filter((r) => r.sheetRow === null);
      if (written.length) {
        // Users sort and delete lines, so find each Job ID's current line.
        let ids: string[] = [];
        await write(async () => {
          ids = await client.readIds(u.sheetId);
        });
        const line = new Map<string, number>();
        ids.forEach((id, i) => {
          if (id && !line.has(id)) line.set(id, i + 2);
        });
        const toUpdate = written.filter((r) => line.has(r.jobId));
        toAppend.push(...written.filter((r) => !line.has(r.jobId)));
        if (toUpdate.length) {
          await write(() =>
            client.update(
              u.sheetId,
              toUpdate.map((r) => ({
                row: line.get(r.jobId)!,
                values: toSheetRow(r.job, r.uj),
              })),
            ),
          );
          synced += await markSynced(
            db,
            u.userId,
            toUpdate.map(({ jobId, version }) => ({
              jobId,
              version,
              sheetRow: line.get(jobId)!,
            })),
          );
        }
      }
      if (toAppend.length) {
        // First sync or after a reset: a reused sheet still holds the old rows.
        const fresh = !(await hasSheetRows(db, u.userId));
        let firstRow = 0;
        await write(async () => {
          if (fresh) await client.clear(u.sheetId, 'jobs!A2:M');
          ({ firstRow } = await client.append(
            u.sheetId,
            toAppend.map((r) => toSheetRow(r.job, r.uj)),
          ));
        });
        synced += await markSynced(
          db,
          u.userId,
          toAppend.map(({ jobId, version }, i) => ({
            jobId,
            version,
            sheetRow: firstRow + i,
          })),
        );
      }
    } catch (e) {
      try {
        if (e instanceof GoogleAuthError) {
          await setGoogleStatus(db, u.userId, 'expired');
          await deps.notifier.notify(
            u.userId,
            'google',
            `⚠️ Job Hunter lost access to your Google Sheet. Alerts still work. Reconnect: ${settings}`,
          );
        } else if (e instanceof SheetGone) {
          await clearGoogleSheet(db, u.userId);
          await deps.notifier.notify(
            u.userId,
            'sheet',
            `Your Job Hunter sheet is gone. Reconnect to make a new one: ${settings}`,
          );
        } else {
          failed++;
          // Safe fields only: Google and Drizzle errors can carry tokens, URLs or row data.
          log.warn(
            {
              userId: u.userId,
              type: e instanceof Error ? e.name : typeof e,
              status: googleErrorStatus(e) || undefined,
            },
            'sheet sync failed',
          );
        }
      } catch (err) {
        log.warn(
          { userId: u.userId, type: (err as Error).name },
          'sheet sync error handling failed',
        );
      }
    }
  }
  if (decryptFailed > 0)
    await alertDaily(
      'decrypt',
      `🚨 sheet_sync: ${decryptFailed} Google tokens could not be decrypted — check ENCRYPTION_KEYS on the worker`,
    );
  if (failed > 0)
    await alertDaily(
      'failed',
      `🚨 sheet_sync: ${failed} users failed to sync — check the worker logs`,
    );
  return { users: list.length, rows: synced, failed };
}
