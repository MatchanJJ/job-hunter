import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  SCOPES,
  buildAuthUrl,
  createPkce,
  exchangeCode,
  startMarkers,
} from '../src/lib/auth/google';

const cfg = {
  clientId: 'cid',
  clientSecret: 'csecret',
  redirectUri: 'https://app.test/api/auth/google/callback',
};

describe('google oauth', () => {
  it('createPkce gives an S256 challenge of the verifier', () => {
    const { verifier, challenge } = createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(challenge).toBe(
      createHash('sha256').update(verifier).digest('base64url'),
    );
  });

  it('buildAuthUrl sets the TRD §6.2 params', () => {
    const u = buildAuthUrl(cfg, 'st', 'ch', 'consent');
    expect(u.origin + u.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    const p = u.searchParams;
    expect(p.get('client_id')).toBe('cid');
    expect(p.get('redirect_uri')).toBe(cfg.redirectUri);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('state')).toBe('st');
    expect(p.get('code_challenge')).toBe('ch');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('access_type')).toBe('offline');
    expect(p.get('prompt')).toBe('consent');
    expect(p.get('scope')).toBe(
      'openid email profile https://www.googleapis.com/auth/drive.file',
    );
    expect(SCOPES).toHaveLength(4);
    expect(
      buildAuthUrl(cfg, 'st', 'ch', 'select_account').searchParams.get(
        'prompt',
      ),
    ).toBe('select_account');
  });

  it('exchangeCode posts the code, verifier and redirect_uri', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id_token: 'idt',
            refresh_token: 'rt',
            scope: 'openid email',
          }),
          { status: 200 },
        ),
    );
    const r = await exchangeCode(cfg, 'the-code', 'the-verifier', fetchFn);
    expect(r).toEqual({
      idToken: 'idt',
      refreshToken: 'rt',
      scopes: 'openid email',
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body as string);
    expect(Object.fromEntries(body)).toEqual({
      client_id: 'cid',
      client_secret: 'csecret',
      code: 'the-code',
      code_verifier: 'the-verifier',
      grant_type: 'authorization_code',
      redirect_uri: cfg.redirectUri,
    });
  });

  it('exchangeCode without a refresh token leaves it undefined', async () => {
    const fetchFn = async () =>
      new Response(JSON.stringify({ id_token: 'idt', scope: 's' }));
    const r = await exchangeCode(cfg, 'c', 'v', fetchFn);
    expect(r.refreshToken).toBeUndefined();
  });

  it('exchangeCode throws on non-2xx', async () => {
    const fetchFn = async () =>
      new Response('{"error":"invalid_grant"}', { status: 400 });
    await expect(exchangeCode(cfg, 'c', 'v', fetchFn)).rejects.toThrow(/400/);
  });
});

describe('startMarkers', () => {
  const m = (q: string) => startMarkers(new URLSearchParams(q));
  it('sets the reconnect marker only for a reconnect start', () => {
    expect(m('consent=1&reconnect=1')).toEqual({
      oauth_retried: '1',
      oauth_reconnect: '1',
    });
  });
  it('a normal start clears a stale reconnect marker', () => {
    expect(m('')).toEqual({ oauth_retried: null, oauth_reconnect: null });
    expect(m('consent=1')).toEqual({
      oauth_retried: '1',
      oauth_reconnect: null,
    });
  });
});
