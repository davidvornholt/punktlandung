import pg, { type Pool } from 'pg';
import { databaseLayer } from '../src/shared/db/database-layer.ts';
import { preservePostgresDates } from '../src/shared/db/postgres-date.ts';

const testDatabaseUrl = (): URL => {
  const configured = Bun.env.DATABASE_URL;
  if (configured !== undefined && configured !== '') {
    return new URL(configured);
  }
  const local = new URL('postgresql://127.0.0.1:15432/punktlandung_dev');
  local.username = 'punktlandung';
  local.password = 'punktlandung';
  return local;
};

const databaseName = (): string =>
  `punktlandung_test_${crypto.randomUUID().replaceAll('-', '')}`;

export const withPostgresTestDatabase = async <Value>(
  use: (pool: Pool) => Promise<Value>,
): Promise<Value> => {
  preservePostgresDates();
  const baseUrl = testDatabaseUrl();
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';
  const name = databaseName();
  const admin = new pg.Pool({ connectionString: adminUrl.href });
  await admin.query(`CREATE DATABASE "${name}"`);
  const isolatedUrl = new URL(baseUrl);
  isolatedUrl.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: isolatedUrl.href });
  try {
    return await use(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
};

/**
 * SqlClient- und Drizzle-Schicht auf der Testdatenbank des Pools, wie im
 * Betrieb. Der Effect-Client öffnet eigene Verbindungen zu derselben URL.
 */
export const postgresTestLayer = (pool: Pool) => {
  const { connectionString } = pool.options;
  if (connectionString === undefined) {
    throw new Error('Der Testpool kennt seine Verbindungs-URL nicht.');
  }
  return databaseLayer(connectionString);
};
