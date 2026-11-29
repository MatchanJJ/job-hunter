import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export class SecretDecryptError extends Error {
  constructor(reason: string) {
    super(`Cannot decrypt secret: ${reason}`);
    this.name = 'SecretDecryptError';
  }
}

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const b64 = (s: string) => {
  if (!B64.test(s) || s.length % 4 !== 0)
    throw new SecretDecryptError('malformed ciphertext');
  return Buffer.from(s, 'base64');
};

export function parseKeyring(json: string): Map<number, Buffer> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('ENCRYPTION_KEYS is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(
      'ENCRYPTION_KEYS must be a JSON object of version to base64 key',
    );
  }
  const ring = new Map<number, Buffer>();
  for (const [version, value] of Object.entries(raw)) {
    if (!/^[1-9]\d*$/.test(version) || Number(version) > 32767) {
      throw new Error('ENCRYPTION_KEYS versions must be integers 1 to 32767');
    }
    const key =
      typeof value === 'string' && B64.test(value)
        ? Buffer.from(value, 'base64')
        : null;
    if (key?.length !== 32) {
      throw new Error(
        `ENCRYPTION_KEYS key for version ${version} must be 32 bytes of base64`,
      );
    }
    ring.set(Number(version), key);
  }
  if (ring.size === 0) throw new Error('ENCRYPTION_KEYS must not be empty');
  return ring;
}

export function encryptSecret(
  plain: string,
  keyring: Map<number, Buffer>,
): { ciphertext: string; keyVersion: number } {
  const keyVersion = Math.max(...keyring.keys());
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyring.get(keyVersion)!, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const ciphertext = [iv, cipher.getAuthTag(), data]
    .map((b) => b.toString('base64'))
    .join('.');
  return { ciphertext, keyVersion };
}

export function decryptSecret(
  ciphertext: string,
  keyVersion: number,
  keyring: Map<number, Buffer>,
): string {
  const key = keyring.get(keyVersion);
  if (!key) throw new SecretDecryptError(`unknown key version ${keyVersion}`);
  const parts = ciphertext.split('.');
  if (parts.length !== 3) throw new SecretDecryptError('malformed ciphertext');
  const [iv, tag, data] = parts.map((p) => b64(p)) as [Buffer, Buffer, Buffer];
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: 16,
    });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    throw new SecretDecryptError('authentication failed');
  }
}

export const last4 = (plain: string): string => plain.slice(-4);
