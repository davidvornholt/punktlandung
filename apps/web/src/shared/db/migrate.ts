import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Effect, Schema } from 'effect';
import type { Pool } from 'pg';

export class DatabaseMigrationError extends Schema.TaggedError<DatabaseMigrationError>()(
  'DatabaseMigrationError',
  { message: Schema.String, cause: Schema.Defect() },
) {}

export const migrationFolder = decodeURIComponent(
  new URL('../../../drizzle', import.meta.url).pathname,
);

export const migrateDatabase = (pool: Pool) =>
  Effect.tryPromise({
    try: () => migrate(drizzle(pool), { migrationsFolder: migrationFolder }),
    catch: (cause) =>
      new DatabaseMigrationError({
        message: 'Die generierten Drizzle-Migrationen sind fehlgeschlagen.',
        cause,
      }),
  });
