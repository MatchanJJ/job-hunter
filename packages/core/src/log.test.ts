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
    for (const s of ['nested_k', 'at_1', 'tok_1', 'key_1', 'goog_1'])
      expect(out).not.toContain(s);
  });
});
