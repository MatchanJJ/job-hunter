import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SecretDecryptError,
  decryptSecret,
  encryptSecret,
  last4,
  parseKeyring,
} from './secretbox';

const ring = (...versions: number[]) =>
  parseKeyring(
    JSON.stringify(
      Object.fromEntries(
        versions.map((v) => [v, randomBytes(32).toString('base64')]),
      ),
    ),
  );

describe('secretbox', () => {
  it('round-trips', () => {
    const kr = ring(1);
    const { ciphertext, keyVersion } = encryptSecret('gsk_abc123', kr);
    expect(decryptSecret(ciphertext, keyVersion, kr)).toBe('gsk_abc123');
  });

  it('uses highest version', () => {
    expect(encryptSecret('x', ring(1, 2)).keyVersion).toBe(2);
  });

  it('decrypts older version', () => {
    const kr = ring(1, 2);
    const old = new Map([[1, kr.get(1)!]]);
    const { ciphertext, keyVersion } = encryptSecret('old', old);
    expect(decryptSecret(ciphertext, keyVersion, kr)).toBe('old');
  });

  it('ciphertext differs per call', () => {
    const kr = ring(1);
    expect(encryptSecret('same', kr).ciphertext).not.toBe(
      encryptSecret('same', kr).ciphertext,
    );
  });

  it('tamper throws', () => {
    const kr = ring(1);
    const { ciphertext, keyVersion } = encryptSecret('secret', kr);
    const [iv, tag, data] = ciphertext.split('.');
    const swapped = (data![0] === 'A' ? 'B' : 'A') + data!.slice(1);
    expect(() =>
      decryptSecret(`${iv}.${tag}.${swapped}`, keyVersion, kr),
    ).toThrow(SecretDecryptError);
  });

  it('truncated auth tag throws', () => {
    const kr = ring(1);
    const { ciphertext, keyVersion } = encryptSecret('secret', kr);
    const [iv, tag, data] = ciphertext.split('.');
    const short = Buffer.from(tag!, 'base64').subarray(0, 4).toString('base64');
    expect(() =>
      decryptSecret(`${iv}.${short}.${data}`, keyVersion, kr),
    ).toThrow(SecretDecryptError);
  });

  it('unknown version throws', () => {
    const kr = ring(1);
    const { ciphertext } = encryptSecret('x', kr);
    expect(() => decryptSecret(ciphertext, 9, kr)).toThrow(SecretDecryptError);
  });

  it('malformed ciphertext throws', () => {
    const kr = ring(1);
    expect(() => decryptSecret('a.b', 1, kr)).toThrow(SecretDecryptError);
    expect(() => decryptSecret('!.!.!', 1, kr)).toThrow(SecretDecryptError);
  });

  it('rejects short key', () => {
    expect(() =>
      parseKeyring(`{"1":"${randomBytes(16).toString('base64')}"}`),
    ).toThrow();
  });

  it('rejects bad keyrings without leaking key material', () => {
    const k = randomBytes(32).toString('base64');
    expect(() => parseKeyring('nope')).toThrow();
    expect(() => parseKeyring('{}')).toThrow();
    expect(() => parseKeyring(`{"0":"${k}"}`)).toThrow();
    expect(() => parseKeyring(`{"32768":"${k}"}`)).toThrow();
    expect(() => parseKeyring(`{"abc":"${k}"}`)).toThrow();
    try {
      parseKeyring(`{"1":"${randomBytes(16).toString('base64')}"}`);
    } catch (e) {
      expect((e as Error).message).not.toMatch(/[A-Za-z0-9+/]{20,}/);
    }
  });

  it('last4', () => {
    expect(last4('gsk_abcd1234')).toBe('1234');
  });
});
