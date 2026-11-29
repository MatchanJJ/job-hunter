import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './log';

function capture() {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(String(chunk));
      cb();
    },
  });
  return { destination, output: () => chunks.join('') };
}

describe('createLogger', () => {
  it('serializes non-Error err values and trims cause', () => {
    const { destination, output } = capture();
    const log = createLogger({ destination });
    log.error({ err: null }, 'a');
    log.error({ err: 'boom' }, 'b');
    const cause = Object.assign(new Error('inner'), { config: 'SECRET_CFG' });
    log.error({ err: new Error('outer', { cause }) }, 'c');
    const out = output();
    expect(out).toContain('"err":"boom"');
    expect(out).toContain('"cause":{"type":"Error","message":"inner"}');
    expect(out).not.toContain('SECRET_CFG');
  });

  it('redacts secrets', () => {
    const { destination, output } = capture();
    createLogger({ destination }).info(
      {
        apiKey: 'gsk_x',
        refreshToken: '1//y',
        headers: { authorization: 'Bearer z' },
      },
      'hi',
    );
    const out = output();
    expect(out).toContain('[Redacted]');
    for (const s of ['gsk_x', '1//y', 'Bearer z']) expect(out).not.toContain(s);
  });

  it('redacts nested keys and the google api key header', () => {
    const { destination, output } = capture();
    createLogger({ destination }).info(
      {
        user: {
          apiKey: 'nested_k',
          accessToken: 'at_1',
          token: 'tok_1',
          key: 'key_1',
        },
        headers: { 'x-goog-api-key': 'goog_1' },
      },
      'hi',
    );
    const out = output();
    expect(out).toContain('[Redacted]');
    for (const s of ['nested_k', 'at_1', 'tok_1', 'key_1', 'goog_1'])
      expect(out).not.toContain(s);
  });

  it('redacts nested headers, snake_case OAuth fields and capitalised Authorization', () => {
    const { destination, output } = capture();
    createLogger({ destination }).info(
      {
        req: {
          headers: {
            authorization: 'Bearer s_nested',
            'x-goog-api-key': 's_goog',
          },
        },
        headers: { Authorization: 'Bearer s_cap' },
        res: { headers: { Authorization: 'Bearer s_cap2' } },
        refresh_token: 's_rt',
        access_token: 's_at',
        client_secret: 's_cs',
        oauth: {
          refresh_token: 's_rt2',
          access_token: 's_at2',
          client_secret: 's_cs2',
        },
      },
      'hi',
    );
    const out = output();
    expect(out).toContain('[Redacted]');
    for (const s of [
      's_nested',
      's_goog',
      's_cap',
      's_cap2',
      's_rt',
      's_at',
      's_cs',
      's_rt2',
      's_at2',
      's_cs2',
    ])
      expect(out).not.toContain(s);
  });

  it('serializes errors without library config or headers', () => {
    const { destination, output } = capture();
    const err = Object.assign(new Error('boom happened'), {
      code: 'E_X',
      status: 401,
      config: { headers: { Authorization: 'Bearer s_err' } },
    });
    createLogger({ destination }).error({ err }, 'failed');
    const out = output();
    expect(out).toContain('boom happened');
    expect(out).toContain('E_X');
    expect(out).not.toContain('s_err');
    expect(out).not.toContain('config');
  });
});
