import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

/**
 * Proves the PostgreSQL features the reservation design relies on (ADR-0004) work in the
 * migrated database: btree_gist exclusion constraints over time ranges.
 */
describe('PostgreSQL baseline', () => {
  const client = new Client({ connectionString: inject('databaseUrl') });

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  it('has the btree_gist extension installed by the baseline migration', async () => {
    const result = await client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'btree_gist'",
    );
    expect(result.rows).toEqual([{ extname: 'btree_gist' }]);
  });

  it('rejects overlapping assignments of the same unit via an exclusion constraint', async () => {
    await client.query(`
      CREATE TEMP TABLE unit_assignment_probe (
        unit_id uuid NOT NULL,
        occupancy tstzrange NOT NULL,
        EXCLUDE USING gist (unit_id WITH =, occupancy WITH &&)
      )`);
    const unit = '0193a3b0-0000-7000-8000-000000000001';
    const insert = (from: string, to: string) =>
      client.query('INSERT INTO unit_assignment_probe VALUES ($1, tstzrange($2, $3))', [unit, from, to]);

    await insert('2026-12-08T09:00:00Z', '2026-12-08T10:00:00Z');
    // Half-open ranges: a back-to-back slot does not overlap.
    await insert('2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z');
    await expect(insert('2026-12-08T09:30:00Z', '2026-12-08T10:30:00Z')).rejects.toMatchObject({ code: '23P01' });
  });
});
