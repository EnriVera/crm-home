import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/011_projects";

/**
 * Migration `011_projects`: the table `project` (PRD-v5 §12.2).
 *
 * What is asserted here is the schema the repository's conventions demand
 * (S6), because the PRD wrote the table with the conventions of another
 * repository:
 *
 * - every column carries the prefix of the table, the timestamps included
 *   (`proj_created_at`, not `created_at`);
 * - the money is NUMERIC(19,4), not the NUMERIC(12,2) of the PRD;
 * - the key is unique per user among the projects that are not deleted.
 */

/** Signal to abort a transaction: Kysely rolls back when the callback throws. */
class RollbackTransaction extends Error {}

describeIntegration("migration 011: the table `project` (integration)", () => {
  let db: Database;

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  afterAll(async () => {
    if (!db) return;
    await cleanupAuthTables(db);
    await db.destroy();
  });

  async function columnsOf(table: string): Promise<string[]> {
    const result = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ${table}
       ORDER BY column_name
    `.execute(db);
    return result.rows.map((row) => row.column_name);
  }

  test("the table exists and every column carries the prefix", async () => {
    const columns = await columnsOf("project");

    expect(columns).toContain("proj_id");
    expect(columns).toContain("proj_user_id");
    expect(columns).toContain("proj_name");
    expect(columns).toContain("proj_key");
    expect(columns).toContain("proj_description");
    expect(columns).toContain("proj_clie_id");
    expect(columns).toContain("proj_status");
    expect(columns).toContain("proj_start_date");
    expect(columns).toContain("proj_target_date");
    expect(columns).toContain("proj_color");
    expect(columns).toContain("proj_icon");
    expect(columns).toContain("proj_hourly_rate");
    expect(columns).toContain("proj_order");
    expect(columns).toContain("proj_next_number");
    expect(columns).toContain("proj_created_at");
    expect(columns).toContain("proj_updated_at");
    expect(columns).toContain("proj_deleted_at");

    // The unprefixed timestamps of PRD-v5 §12.2 do not exist here.
    expect(columns).not.toContain("created_at");
    expect(columns).not.toContain("updated_at");
    expect(columns).not.toContain("deleted_at");
  });

  test("the money is NUMERIC(19,4), not the NUMERIC(12,2) of the PRD", async () => {
    const result = await sql<{ numeric_precision: number; numeric_scale: number }>`
      SELECT numeric_precision, numeric_scale
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'project'
         AND column_name = 'proj_hourly_rate'
    `.execute(db);

    expect(result.rows[0]?.numeric_precision).toBe(19);
    expect(result.rows[0]?.numeric_scale).toBe(4);
  });

  test("the key is unique per user among the projects that are not deleted", async () => {
    const result = await sql<{ indexdef: string }>`
      SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public'
         AND tablename = 'project'
         AND indexname = 'uq_project_user_key'
    `.execute(db);

    const definition = result.rows[0]?.indexdef ?? "";
    expect(definition).toContain("UNIQUE");
    expect(definition).toContain("proj_user_id");
    expect(definition).toContain("proj_key");
    expect(definition).toContain("proj_deleted_at IS NULL");
  });

  test("`up` is idempotent", async () => {
    await up(db as unknown as Kysely<unknown>);
    await up(db as unknown as Kysely<unknown>);

    expect(await columnsOf("project")).toContain("proj_id");
  });

  /**
   * The `down` of the 011 drops the table `project`, and the table `task`
   * (migration 014) has a foreign key to it: the dependent table has to go
   * first or the drop fails with "cannot drop table project because other
   * objects depend on it".
   */
  async function downProjectsChange(trx: Transaction<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS task CASCADE`.execute(trx);
    await down(trx);
  }

  test("`down` drops the table and `up` brings it back", async () => {
    try {
      await db.transaction().execute(async (trx) => {
        await downProjectsChange(trx as unknown as Transaction<unknown>);
        const afterDown = await sql<{ count: string }>`
          SELECT count(*)::text AS count
            FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'project'
        `.execute(trx);
        expect(Number(afterDown.rows[0]?.count)).toBe(0);

        await up(trx as unknown as Transaction<unknown>);
        const afterUp = await sql<{ count: string }>`
          SELECT count(*)::text AS count
            FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'project'
        `.execute(trx);
        expect(Number(afterUp.rows[0]?.count)).toBe(1);

        throw new RollbackTransaction();
      });
    } catch (error) {
      if (error instanceof RollbackTransaction) return;
      throw error;
    }
  });
});
