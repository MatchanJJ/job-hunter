import { GoogleAuthError, decryptSecret, type SheetsClient } from '@jh/core';
import {
  getGoogleConnection,
  saveGoogleSheet,
  setGoogleStatus,
  type Db,
} from '@jh/db';

export type CreateSheetResult =
  { ok: true; url: string } | { ok: false; error: 'reconnect' | 'retry' };

export type SheetDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  sheetsFor: (accessToken: string) => SheetsClient;
  refresh: (refreshToken: string) => Promise<string>;
};

/** Creates the user's sheet in their Drive, or returns the existing one (TRD §6.4). */
export async function createUserSheetFor(
  { db, keyring, sheetsFor, refresh }: SheetDeps,
  userId: string,
): Promise<CreateSheetResult> {
  const conn = await getGoogleConnection(db, userId);
  if (!conn) return { ok: false, error: 'reconnect' };
  try {
    const refreshToken = decryptSecret(
      conn.refreshTokenEnc,
      conn.keyVersion,
      keyring,
    );
    const sheets = sheetsFor(await refresh(refreshToken));
    await setGoogleStatus(db, userId, 'ok');
    if (conn.sheetId && conn.sheetUrl && (await sheets.exists(conn.sheetId)))
      return { ok: true, url: conn.sheetUrl };
    const first = conn.name.trim().split(/\s+/)[0];
    const made = await sheets.create(
      first ? `Job Hunter — ${first}` : 'Job Hunter',
    );
    await saveGoogleSheet(db, userId, made);
    return { ok: true, url: made.url };
  } catch (e) {
    if (e instanceof GoogleAuthError) {
      await setGoogleStatus(db, userId, 'expired');
      return { ok: false, error: 'reconnect' };
    }
    return { ok: false, error: 'retry' };
  }
}
