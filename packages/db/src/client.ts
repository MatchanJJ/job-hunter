import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export function createDb(url: string) {
  return drizzle(new pg.Pool({ connectionString: url }), { schema });
}

export type Db = ReturnType<typeof createDb>;
