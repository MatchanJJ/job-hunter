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
import type { Notifier } from '../lib/notify';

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
};

class SheetGone extends Error {}

/** TRD §7.6: push each user's changed rows to their sheet; one user's failure never stops the rest. */
export async function runSheetSync(
  deps: SheetSyncDeps,
): Promise<{ users: number; rows: number }> {
  const { db, log, google } = deps;
  const settings = `${escapeHtml(deps.appUrl)}/settings`;
  const list = await listSheetSyncUsers(db);
  let synced = 0;
  let decryptFailed = 0;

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
          const gone =
            googleErrorStatus(e) === 404 ||
            !(await client.exists(u.sheetId).catch(() => true));
          throw gone ? new SheetGone() : e;
        }
      };

      const toUpdate = rows.filter((r) => r.sheetRow !== null);
      const toAppend = rows.filter((r) => r.sheetRow === null);
      if (toUpdate.length) {
        await write(() =>
          client.update(
            u.sheetId,
            toUpdate.map((r) => ({
              row: r.sheetRow!,
              values: toSheetRow(r.job, r.uj),
            })),
          ),
        );
        synced += await markSynced(
          db,
          u.userId,
          toUpdate.map(({ jobId, version }) => ({ jobId, version })),
        );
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
    await deps.notifier.notifyAdmins(
      `🚨 sheet_sync: ${decryptFailed} Google tokens could not be decrypted — check ENCRYPTION_KEYS on the worker`,
    );
  return { users: list.length, rows: synced };
}
