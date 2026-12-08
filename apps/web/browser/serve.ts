// biome-ignore-all lint/style/useNamingConvention: Die Einstellungen des Servers sind Umgebungsvariablen.
import { serveOnFreshDatabase } from '@davidvornholt/browser-testing/fresh-database';
import { Effect } from 'effect';
import pg from 'pg';
import { migrateDatabase } from '../src/shared/db/migrate.ts';
import { preservePostgresDates } from '../src/shared/db/postgres-date.ts';
import { appOrigin, appPort } from './addresses.ts';

// Der Produktions-Build auf einer frischen, migrierten Datenbank. Alle Werte
// unten sind öffentlich und taugen nur auf diesem Rechner.

preservePostgresDates();

await serveOnFreshDatabase({
  databasePrefix: 'punktlandung_browser',
  prepare: async (databaseUrl) => {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    await Effect.runPromise(
      migrateDatabase(pool).pipe(
        Effect.ensuring(Effect.promise(() => pool.end())),
      ),
    );
  },
  command: ['bun', 'run', 'start'],
  environment: {
    PORT: String(appPort),
    BETTER_AUTH_URL: appOrigin,
    BETTER_AUTH_SECRET: 'browser-journeys-not-a-secret-0123456789012',
    GITHUB_CLIENT_ID: 'browser-journeys-client-id',
    GITHUB_CLIENT_SECRET: 'browser-journeys-client-secret',
    GITHUB_ALLOWED_ACCOUNT_ID: '157214705',
  },
});
