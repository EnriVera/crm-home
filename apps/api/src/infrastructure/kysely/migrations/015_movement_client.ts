import { sql, type Kysely } from "kysely";

/**
 * Migration `015_movement_client`: the client of a movement (S9, D10).
 *
 * `income` and `expense` had no client column, so "which client makes me
 * the most money" could not be a query over the model. The column is:
 *
 * - ADDITIVE and NULLABLE: a structural expense has no client, and every
 *   movement that already exists stays in NULL instead of being given an
 *   owner it never had. Nothing is backfilled here.
 * - WITHOUT a foreign key to `client`, the same criterion as the four link
 *   columns of `008_timer_runs.ts:20-27`: migration `002_tasks` drops and
 *   recreates `client` (with `task`, `types` and `categories`), and an FK
 *   to it would break that test. Deletion is logical all over the domain,
 *   so referential integrity is the application's job. Do not "fix" this
 *   by adding the FK.
 * - WITHOUT an index: no query filters nor aggregates by client yet (the
 *   list filters by user, date and text; the account balance aggregates by
 *   account). The index arrives with the first query that needs it.
 *
 * Idempotent (`ADD COLUMN IF NOT EXISTS`). The `down` is destructive: the
 * client of a movement lived nowhere else, so it cannot be rebuilt from any
 * other table.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE income ADD COLUMN IF NOT EXISTS inco_clie_id UUID
  `.execute(db);

  await sql`
    ALTER TABLE expense ADD COLUMN IF NOT EXISTS expe_clie_id UUID
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE income DROP COLUMN IF EXISTS inco_clie_id`.execute(db);
  await sql`ALTER TABLE expense DROP COLUMN IF EXISTS expe_clie_id`.execute(db);
}
