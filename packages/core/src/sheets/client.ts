import { auth, sheets as sheetsApi, type sheets_v4 } from '@googleapis/sheets';
import { SHEET_HEADERS } from './columns';

export type SheetsClient = {
  create(title: string): Promise<{ id: string; url: string }>;
  exists(id: string): Promise<boolean>;
  append(id: string, rows: string[][]): Promise<{ firstRow: number }>;
  update(id: string, rows: { row: number; values: string[] }[]): Promise<void>;
  clear(id: string, range: string): Promise<void>;
  /** Job IDs in column A from row 2 on; index i is sheet line i + 2. */
  readIds(id: string): Promise<string[]>;
};

const TIMEOUT_MS = 30_000;

/** HTTP status of a Google API error; gaxios exposes it as `status` and `code`. */
export const googleErrorStatus = (e: unknown): number =>
  Number(
    (e as { status?: unknown })?.status ?? (e as { code?: unknown })?.code,
  );

export class GoogleAuthError extends Error {
  constructor(message: 'invalid_grant') {
    super(message);
    this.name = 'GoogleAuthError';
  }
}

/** Exchanges a refresh token for an access token. Errors never carry the response body or tokens. */
export async function refreshAccessToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
  };
  if (body.error === 'invalid_grant')
    throw new GoogleAuthError('invalid_grant');
  if (!res.ok || !body.access_token)
    throw new Error(`Google token refresh failed (HTTP ${res.status})`);
  return body.access_token;
}

const TAB = 'jobs';
const LAST_COL = 'M';
const col = (i: number) => ({
  sheetId: 0,
  startColumnIndex: i,
  endColumnIndex: i + 1,
});
const grey = { red: 0.95, green: 0.95, blue: 0.95 };
const green = { red: 0.85, green: 0.94, blue: 0.85 };
const amber = { red: 1, green: 0.93, blue: 0.75 };

const score = (
  type: 'NUMBER_GREATER_THAN_EQ' | 'NUMBER_BETWEEN',
  values: string[],
  backgroundColor: object,
): sheets_v4.Schema$Request => ({
  addConditionalFormatRule: {
    index: 0,
    rule: {
      ranges: [{ ...col(2), startRowIndex: 1 }],
      booleanRule: {
        condition: {
          type,
          values: values.map((userEnteredValue) => ({ userEnteredValue })),
        },
        format: { backgroundColor },
      },
    },
  },
});

/** DESIGN-BRIEF §7 formatting; widths: Title wide, Reasons / Red flags wrapped. */
const FORMAT: sheets_v4.Schema$Request[] = [
  { setBasicFilter: { filter: { range: { sheetId: 0 } } } },
  ...(
    [
      [1, 320],
      [8, 320],
      [9, 240],
    ] as const
  ).map(([i, pixelSize]) => ({
    updateDimensionProperties: {
      range: {
        sheetId: 0,
        dimension: 'COLUMNS',
        startIndex: i,
        endIndex: i + 1,
      },
      properties: { pixelSize },
      fields: 'pixelSize',
    },
  })),
  ...[8, 9].map((i) => ({
    repeatCell: {
      range: { ...col(i), startRowIndex: 1 },
      cell: { userEnteredFormat: { wrapStrategy: 'WRAP' } },
      fields: 'userEnteredFormat.wrapStrategy',
    },
  })),
  // Rules apply in order: 50-74 is added last at index 0 so >=75 is evaluated first below.
  score('NUMBER_BETWEEN', ['50', '74.999'], amber),
  score('NUMBER_GREATER_THAN_EQ', ['75'], green),
  {
    addConditionalFormatRule: {
      index: 2,
      rule: {
        ranges: [{ sheetId: 0, startRowIndex: 1 }],
        booleanRule: {
          condition: {
            type: 'CUSTOM_FORMULA',
            values: [{ userEnteredValue: '=$E2="applied"' }],
          },
          format: { textFormat: { bold: true } },
        },
      },
    },
  },
];

export function createSheetsClient(
  accessToken: string,
  // injectable for tests
  api: sheets_v4.Sheets = (() => {
    const oauth = new auth.OAuth2();
    oauth.setCredentials({ access_token: accessToken });
    return sheetsApi({ version: 'v4', auth: oauth, timeout: TIMEOUT_MS });
  })(),
): SheetsClient {
  const write = { valueInputOption: 'USER_ENTERED' };

  return {
    async create(title) {
      const { data } = await api.spreadsheets.create({
        requestBody: {
          properties: { title },
          sheets: [
            {
              properties: {
                sheetId: 0,
                title: TAB,
                gridProperties: { frozenRowCount: 1 },
              },
              data: [
                {
                  startRow: 0,
                  startColumn: 0,
                  rowData: [
                    {
                      values: SHEET_HEADERS.map((h) => ({
                        userEnteredValue: { stringValue: h },
                        userEnteredFormat: {
                          textFormat: { bold: true },
                          backgroundColor: grey,
                        },
                      })),
                    },
                  ],
                },
              ],
            },
          ],
        },
        fields: 'spreadsheetId,spreadsheetUrl',
      });
      const id = data.spreadsheetId!;
      // Best effort: the sheet exists and its header is frozen and bold already, and
      // throwing here would orphan it in Drive and make Retry create another.
      await api.spreadsheets
        .batchUpdate({ spreadsheetId: id, requestBody: { requests: FORMAT } })
        .catch(() => {});
      return { id, url: data.spreadsheetUrl! };
    },

    async exists(id) {
      try {
        await api.spreadsheets.get({
          spreadsheetId: id,
          fields: 'spreadsheetId',
        });
        return true;
      } catch (e) {
        const code = googleErrorStatus(e);
        // 403 is Google's answer for a file we can no longer access
        if (code === 404 || code === 403) return false;
        throw e;
      }
    },

    async append(id, rows) {
      const { data } = await api.spreadsheets.values.append({
        spreadsheetId: id,
        range: `${TAB}!A:${LAST_COL}`,
        insertDataOption: 'INSERT_ROWS',
        ...write,
        requestBody: { values: rows },
      });
      const m = /(\d+):[A-Z]+\d+$/.exec(data.updates?.updatedRange ?? '');
      if (!m) throw new Error('Sheets append returned no updatedRange');
      return { firstRow: Number(m[1]) };
    },

    async update(id, rows) {
      if (!rows.length) return;
      await api.spreadsheets.values.batchUpdate({
        spreadsheetId: id,
        requestBody: {
          ...write,
          data: rows.map((r) => ({
            range: `${TAB}!A${r.row}:${LAST_COL}${r.row}`,
            values: [r.values],
          })),
        },
      });
    },

    async clear(id, range) {
      await api.spreadsheets.values.clear({ spreadsheetId: id, range });
    },

    async readIds(id) {
      const { data } = await api.spreadsheets.values.get({
        spreadsheetId: id,
        range: `${TAB}!A2:A`,
      });
      return (data.values ?? []).map((r) => String(r[0] ?? ''));
    },
  };
}
