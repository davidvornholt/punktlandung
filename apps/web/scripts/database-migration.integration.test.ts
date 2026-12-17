import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import type { Pool } from 'pg';
import { migrateDatabase } from '../src/shared/db/migrate.ts';
import { withPostgresTestDatabase } from './postgres-test-database.ts';

const columnDefaults = async (
  pool: Pool,
): Promise<ReadonlyArray<Record<string, string | null>>> => {
  const result = await pool.query<Record<string, string | null>>(`
    SELECT
      table_name AS "tableName",
      column_name AS "columnName",
      data_type AS "dataType",
      is_nullable AS "isNullable",
      column_default AS "columnDefault"
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('subject', 'school_year_subject')
      AND column_name = 'weighting'
    ORDER BY table_name
  `);
  return result.rows;
};

const expectedWeightingColumns = [
  {
    tableName: 'school_year_subject',
    columnName: 'weighting',
    dataType: 'jsonb',
    isNullable: 'NO',
    columnDefault: null,
  },
  {
    tableName: 'subject',
    columnName: 'weighting',
    dataType: 'jsonb',
    isNullable: 'NO',
    columnDefault: null,
  },
];

describe('Datenbankmigrationen', () => {
  it('deployt eine frische Datenbank ohne Gewichtungs-Defaults', () =>
    withPostgresTestDatabase(async (pool) => {
      await Effect.runPromise(migrateDatabase(pool));

      expect(await columnDefaults(pool)).toEqual(expectedWeightingColumns);
    }));
});
