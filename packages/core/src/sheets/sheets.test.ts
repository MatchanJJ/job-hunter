import { describe, expect, it } from 'vitest';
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
    let seen: { url: string; body: string } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, body: String(init.body) };
      return new Response(JSON.stringify({ access_token: 'at-1' }));
    }) as unknown as typeof fetch;
    expect(await refreshAccessToken('rt-1', 'cid', 'csec', f)).toBe('at-1');
    expect(seen!.url).toBe('https://oauth2.googleapis.com/token');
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
