import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

// Message only: pg errors can echo connection details.
const reportError = (err: Error) =>
  console.error(`db pool error: ${err.message}`);

export function createDb(
  url: string,
  opts: { onError?: (err: Error) => void } = {},
) {
  const pool = new pg.Pool({
    connectionString: url,
    // Must stay under the cloud's ~4-minute idle-connection drop.
    keepAlive: true,
    keepAliveInitialDelayMillis: 60_000,
  });
  // Without a listener an idle-client error would crash the process.
  pool.on('error', opts.onError ?? reportError);
  return drizzle(pool, { schema });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
