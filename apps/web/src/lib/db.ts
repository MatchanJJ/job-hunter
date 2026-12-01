import { parseKeyring } from '@jh/core';
import { createDb, type Db } from '@jh/db';
import { env } from './env';

let db: Db | undefined;
let keyring: Map<number, Buffer> | undefined;

export const getDb = () => (db ??= createDb(env().DATABASE_URL));
export const getKeyring = () =>
  (keyring ??= parseKeyring(env().ENCRYPTION_KEYS));
