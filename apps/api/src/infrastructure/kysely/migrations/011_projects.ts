import { sql, type Kysely } from "kysely";

/**
 * Migration `011_projects` — the table `project` (PRD-v5 §12.2).
 *
 * The PRD writes the table with the conventions of another repository: the
 * timestamps without the table prefix and the money as NUMERIC(12,2). This
 * migration follows the conventions of THIS repository instead (S6):
 *
 * - every column carries the table prefix, including the timestamps
 *   (`proj_created_at`, not `created_at`);
 * - the money is NUMERIC(19,4) and travels as a string
 *   (`packages/contract/src/shared/money/index.ts`), never NUMERIC(12,2);
 * - `proj_user_id` references `"user"(user_id)`, the soft delete is
 *   `proj_deleted_at` and the indexes are partial (`WHERE … IS NULL`);
 * - the statements are raw `sql` templates and `CREATE TABLE IF NOT EXISTS`,
 *   so the migration can run twice over the same database with no effect.
 *
 * The table:
 *
 * - `proj_key` is the prefix of the task identifier `<KEY>-<n>` (D-v5-6):
 *   2 to 5 uppercase letters, unique per user. The API normalises the key
 *   to uppercase before writing it, so the unique index covers the
 *   case-insensitive uniqueness.
 * - `proj_status` is the closed set of PRD-v5 §8.1: `planned`, `active`,
 *   `paused`, `completed`, `canceled`. `archive` sets `canceled` (the
 *   project is not in play any more); `remove` soft-deletes the row.
 * - `proj_next_number` starts at 1 and is NOT touched by this unit: the
 *   number is consumed when the first task of the project is created, inside
 *   the transaction that creates it (PRD-v5 §12.2, migration 012).
 * - `proj_clie_id` and `proj_hourly_rate` are both optional. The project
 *   stores the client's link and the rate of its own; the effective rate is
 *   resolved by cascade (task → project → client → account default) and the
 *   snapshot is taken when a time entry closes (D-v5-8), not here.
 *
 * The `down` drops the indexes and the table, in the reverse order of the
 * creation. It is destructive, like the `down` of every other migration of
 * this repository.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS project (
      proj_id UUID PRIMARY KEY,
      proj_user_id UUID NOT NULL REFERENCES "user"(user_id),
      proj_name TEXT NOT NULL,
      proj_key TEXT NOT NULL,
      proj_description TEXT,
      proj_clie_id UUID REFERENCES client(clie_id),
      proj_status TEXT NOT NULL DEFAULT 'planned'
        CHECK (proj_status IN ('planned', 'active', 'paused', 'completed', 'canceled')),
      proj_start_date DATE,
      proj_target_date DATE,
      proj_color TEXT,
      proj_icon TEXT,
      proj_hourly_rate NUMERIC(19, 4),
      proj_order DOUBLE PRECISION NOT NULL DEFAULT 0,
      proj_next_number INT NOT NULL DEFAULT 1,
      proj_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      proj_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      proj_deleted_at TIMESTAMPTZ
    )
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_project_user
      ON project (proj_user_id) WHERE proj_deleted_at IS NULL
  `.execute(db);

  // The list of projects is ordered by `proj_order`, so the index carries it.
  await sql`
    CREATE INDEX IF NOT EXISTS idx_project_user_order
      ON project (proj_user_id, proj_order) WHERE proj_deleted_at IS NULL
  `.execute(db);

  // The key is unique per user among the projects that are not deleted: a
  // soft-deleted project frees its key (PRD-v5 §12.2).
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_project_user_key
      ON project (proj_user_id, proj_key) WHERE proj_deleted_at IS NULL
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS uq_project_user_key`.execute(db);
  await sql`DROP INDEX IF EXISTS idx_project_user_order`.execute(db);
  await sql`DROP INDEX IF EXISTS idx_project_user`.execute(db);
  await sql`DROP TABLE IF EXISTS project`.execute(db);
}
