import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database, DatabaseSchema } from "./database";
import { down, up } from "./migrations/015_movement_client";

/**
 * Migration `015_movement_client`: the client of a movement (S9, D10).
 *
 * What is asserted here is the shape D10 binds:
 * - the column is nullable and additive (existing movements stay NULL);
 * - there is NO foreign key to `client` (same criterion as 008: migration
 *   002 drops and recreates `client`, so an FK would break that test);
 * - `up` is idempotent and `down` takes the column away without touching
 *   the rows around it, and `up` brings it back.
 */

/** Signal to abort a transaction: Kysely rolls back when the callback throws. */
class RollbackTransaction extends Error {}

describeIntegration("migration 015: the client of a movement (integration)", () => {
  let db: Database;

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  afterAll(async () => {
    if (!db) return;
    await cleanupAuthTables(db);
    await db.destroy();
  });

  async function columnInfo(
    table: string,
    column: string,
    executor: Database | Transaction<DatabaseSchema> = db,
  ): Promise<{ data_type: string; is_nullable: string } | undefined> {
    const result = await sql<{ data_type: string; is_nullable: string }>`
      SELECT data_type, is_nullable
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = ${table}
         AND column_name = ${column}
    `.execute(executor);
    return result.rows[0];
  }

  async function foreignKeysOf(table: string, column: string): Promise<string[]> {
    const result = await sql<{ constraint_name: string }>`
      SELECT tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name
       WHERE tc.table_schema = 'public'
         AND tc.constraint_type = 'FOREIGN KEY'
         AND tc.table_name = ${table}
         AND kcu.column_name = ${column}
    `.execute(db);
    return result.rows.map((row) => row.constraint_name);
  }

  test("`income.inco_clie_id` is nullable and has no foreign key", async () => {
    const column = await columnInfo("income", "inco_clie_id");
    expect(column?.data_type).toBe("uuid");
    expect(column?.is_nullable).toBe("YES");
    expect(await foreignKeysOf("income", "inco_clie_id")).toEqual([]);
  });

  test("`expense.expe_clie_id` is nullable and has no foreign key", async () => {
    const column = await columnInfo("expense", "expe_clie_id");
    expect(column?.data_type).toBe("uuid");
    expect(column?.is_nullable).toBe("YES");
    expect(await foreignKeysOf("expense", "expe_clie_id")).toEqual([]);
  });

  test("`up` is idempotent", async () => {
    await up(db as unknown as Kysely<unknown>);
    await up(db as unknown as Kysely<unknown>);

    expect(await columnInfo("income", "inco_clie_id")).toBeDefined();
    expect(await columnInfo("expense", "expe_clie_id")).toBeDefined();
  });

  test("`down` drops the columns and `up` brings them back", async () => {
    try {
      await db.transaction().execute(async (trx) => {
        const tx = trx as unknown as Transaction<unknown>;
        const txCheck = trx as unknown as Transaction<DatabaseSchema>;
        await down(tx);
        expect(
          await columnInfo("income", "inco_clie_id", txCheck),
        ).toBeUndefined();
        expect(
          await columnInfo("expense", "expe_clie_id", txCheck),
        ).toBeUndefined();

        await up(tx);
        const incomeColumn = await columnInfo(
          "income",
          "inco_clie_id",
          txCheck,
        );
        const expenseColumn = await columnInfo(
          "expense",
          "expe_clie_id",
          txCheck,
        );
        expect(incomeColumn?.is_nullable).toBe("YES");
        expect(expenseColumn?.is_nullable).toBe("YES");

        throw new RollbackTransaction();
      });
    } catch (error) {
      if (error instanceof RollbackTransaction) return;
      throw error;
    }
  });
});
