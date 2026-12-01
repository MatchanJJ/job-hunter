import { describe, expect, it, vi } from 'vitest';
import {
  GoogleAuthError,
  SHEET_HEADERS,
  createSheetsClient,
  refreshAccessToken,
} from '..';

const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('SHEET_HEADERS', () => {
  it('header order is exact', () => {
    expect([...SHEET_HEADERS]).toEqual([
      'Job ID',
      'Title',
      'Score',
      'Fit',
      'Status',
      'Salary',
      'Type',
      'Hours/wk',
      'Reasons',
      'Red flags',
      'Link',
      'Found',
      'Updated',
    ]);
  });
});

describe('refreshAccessToken', () => {
  it('posts a refresh_token grant and returns the access token', async () => {
    let seen: { url: string; body: string; signal: unknown } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, body: String(init.body), signal: init.signal };
      return new Response(JSON.stringify({ access_token: 'at-1' }));
    }) as unknown as typeof fetch;
    expect(await refreshAccessToken('rt-1', 'cid', 'csec', f)).toBe('at-1');
    expect(seen!.url).toBe('https://oauth2.googleapis.com/token');
    expect(seen!.signal).toBeInstanceOf(AbortSignal);
    const p = new URLSearchParams(seen!.body);
    expect(p.get('grant_type')).toBe('refresh_token');
    expect(p.get('refresh_token')).toBe('rt-1');
  });

  it('invalid_grant throws GoogleAuthError', async () => {
    const f = reply(400, { error: 'invalid_grant' });
    await expect(refreshAccessToken('rt', 'c', 's', f)).rejects.toMatchObject({
      name: 'GoogleAuthError',
      message: 'invalid_grant',
    });
    await expect(refreshAccessToken('rt', 'c', 's', f)).rejects.toBeInstanceOf(
      GoogleAuthError,
    );
  });

  it('other failures throw without body or token in the message', async () => {
    const f = reply(500, { error: 'boom', detail: 'SECRET-BODY' });
    const e = await refreshAccessToken('rt-secret', 'c', 's', f).catch(
      (x: Error) => x,
    );
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(GoogleAuthError);
    expect((e as Error).message).not.toMatch(/SECRET-BODY|rt-secret/);
  });
});

describe('createSheetsClient.create', () => {
  it('still returns the sheet when the formatting call fails', async () => {
    const api = {
      spreadsheets: {
        create: async () => ({
          data: { spreadsheetId: 'sid', spreadsheetUrl: 'https://s/sid' },
        }),
        batchUpdate: async () => {
          throw new Error('format failed');
        },
      },
    };
    const c = createSheetsClient('at', api as never);
    expect(await c.create('t')).toEqual({ id: 'sid', url: 'https://s/sid' });
  });
});

describe('createSheetsClient values', () => {
  const failGet = (err: unknown) =>
    createSheetsClient('at', {
      spreadsheets: {
        get: async () => {
          throw err;
        },
      },
    } as never);

  it('exists() is false on 404/403 from status or code', async () => {
    for (const e of [
      { status: 404 },
      { code: 404 },
      { status: 403 },
      { code: '403' },
    ])
      expect(await failGet(e).exists('sid')).toBe(false);
  });

  it('exists() rethrows other errors and is true on success', async () => {
    const boom = { status: 500 };
    await expect(failGet(boom).exists('sid')).rejects.toBe(boom);
    const ok = createSheetsClient('at', {
      spreadsheets: { get: async () => ({ data: {} }) },
    } as never);
    expect(await ok.exists('sid')).toBe(true);
  });

  it('append parses firstRow from updatedRange', async () => {
    const append = vi.fn(async () => ({
      data: { updates: { updatedRange: 'jobs!A5:M7' } },
    }));
    const c = createSheetsClient('at', {
      spreadsheets: { values: { append } },
    } as never);
    expect(await c.append('sid', [['a'], ['b'], ['c']])).toEqual({
      firstRow: 5,
    });
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        spreadsheetId: 'sid',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [['a'], ['b'], ['c']] },
      }),
    );
  });

  it('update uses values.batchUpdate with USER_ENTERED', async () => {
    const batchUpdate = vi.fn(async () => ({ data: {} }));
    const c = createSheetsClient('at', {
      spreadsheets: { values: { batchUpdate } },
    } as never);
    await c.update('sid', [{ row: 4, values: ['x', 'y'] }]);
    expect(batchUpdate).toHaveBeenCalledWith({
      spreadsheetId: 'sid',
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: [{ range: 'jobs!A4:M4', values: [['x', 'y']] }],
      },
    });
  });

  it('clear calls values.clear', async () => {
    const clear = vi.fn(async () => ({ data: {} }));
    const c = createSheetsClient('at', {
      spreadsheets: { values: { clear } },
    } as never);
    await c.clear('sid', 'jobs!A2:M');
    expect(clear).toHaveBeenCalledWith({
      spreadsheetId: 'sid',
      range: 'jobs!A2:M',
    });
  });

  it('readIds reads column A from row 2, blanks as empty strings', async () => {
    const get = vi.fn(async () => ({
      data: { values: [['ojph_1'], [], ['ojph_3']] },
    }));
    const c = createSheetsClient('at', {
      spreadsheets: { values: { get } },
    } as never);
    expect(await c.readIds('sid')).toEqual(['ojph_1', '', 'ojph_3']);
    expect(get).toHaveBeenCalledWith({
      spreadsheetId: 'sid',
      range: 'jobs!A2:A',
    });
    const empty = createSheetsClient('at', {
      spreadsheets: { values: { get: async () => ({ data: {} }) } },
    } as never);
    expect(await empty.readIds('sid')).toEqual([]);
  });
});
