import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Transaction } from "kysely";
import { cleanupAuthTables, cleanupTasksTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/010c_task_type_nullable";

/**
 * Migration `010c_task_type_nullable`: `task.task_type_id` stops being
 * NOT NULL (PRD-v5 §12.1-3: "the contract accepts it as null, the spec said
 * NOT NULL. v5 decision: nullable").
 *
 * What is tested here is the observable BEHAVIOUR of the database:
 *   1. a task WITHOUT type can be inserted (the column accepts NULL),
 *   2. a task WITH type can still be inserted (nothing broke),
 *   3. `up` makes the column nullable and `down` makes it NOT NULL again.
 *
 * The column keeps its name (`task_type_id`, without the prefix of the
 * table): PRD-v4 §13 documents names that do not exist and PRD-v5 §12.1-1
 * says the real schema of the code wins. This migration only drops the
 * NOT NULL; it renames nothing.
 */

/**
 * The internal signal to abort the transaction of a test: Kysely does a
 * rollback when the callback throws, and a commit when it ends well.
 */
class RollbackTransaction extends Error {}

describeIntegration(
  "migration 010c: `task_type_id` is nullable (integration)",
  () => {
    let db: Database;

    beforeAll(async () => {
      db = await openTestDatabase();
    });

    afterAll(async () => {
      if (!db) return;
      await cleanupTasksTables(db);
      await cleanupAuthTables(db);
      await db.destroy();
    });

    async function seedUser(): Promise<string> {
      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m010c-${Date.now()}-${Math.random()}@example.com`}, 'M010C')`.execute(
        db,
      );
      return userId;
    }

    async function seedState(userId: string): Promise<string> {
      const stateId = crypto.randomUUID();
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                VALUES (${stateId}, ${userId}, 'Pendiente', 999)`.execute(db);
      return stateId;
    }

    async function seedType(userId: string): Promise<string> {
      const typeId = crypto.randomUUID();
      await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                VALUES (${typeId}, ${userId}, 'Tarea', '{tasks}')`.execute(db);
      return typeId;
    }

    /**
     * Runs the callback in a transaction that is ABORTED (rollback).
     *
     * The migration is tested over a database that already has it applied:
     * without the rollback, the `down` of a test would leave the schema of
     * the test database in the old state and would break the other suites.
     */
    async function inRolledBackTransaction(
      fn: (trx: Transaction<unknown>) => Promise<void>,
    ): Promise<void> {
      try {
        await db.transaction().execute(async (trx) => {
          await fn(trx as unknown as Transaction<unknown>);
          throw new RollbackTransaction();
        });
      } catch (error) {
        if (error instanceof RollbackTransaction) return;
        throw error;
      }
    }

    test("a task WITHOUT type can be inserted", async () => {
      const userId = await seedUser();
      const stateId = await seedState(userId);
      const taskId = crypto.randomUUID();

      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_type_id, task_tast_id)
                VALUES (${taskId}, ${userId}, 'Sin tipo', NULL, ${stateId})`.execute(
        db,
      );

      const stored = await sql<{ task_type_id: string | null }>`
        SELECT task_type_id FROM task WHERE task_id = ${taskId}
      `.execute(db);
      expect(stored.rows[0]?.task_type_id).toBeNull();
    });

    test("a task WITH type can still be inserted", async () => {
      const userId = await seedUser();
      const stateId = await seedState(userId);
      const typeId = await seedType(userId);
      const taskId = crypto.randomUUID();

      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_type_id, task_tast_id)
                VALUES (${taskId}, ${userId}, 'Con tipo', ${typeId}, ${stateId})`.execute(
        db,
      );

      const stored = await sql<{ task_type_id: string | null }>`
        SELECT task_type_id FROM task WHERE task_id = ${taskId}
      `.execute(db);
      expect(stored.rows[0]?.task_type_id).toBe(typeId);
    });

    /**
     * Whether the column `task.task_type_id` accepts NULL ("YES") or
     * not ("NO").
     *
     * It is read from `information_schema` instead of provoking the
     * error: inside a transaction a failed statement aborts it, and the
     * rest of the test could not run.
     */
    async function typeColumnNullability(
      trx: Transaction<unknown>,
    ): Promise<string> {
      const result = await sql<{ is_nullable: string }>`
        SELECT is_nullable
          FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'task'
           AND column_name = 'task_type_id'
      `.execute(trx);
      return result.rows[0]?.is_nullable ?? "";
    }

    test("`up` drops the NOT NULL and `down` puts it back", async () => {
      await inRolledBackTransaction(async (trx) => {
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010c-${Date.now()}-${Math.random()}@example.com`}, 'M010C')`.execute(
          trx,
        );
        const stateId = crypto.randomUUID();
        await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                  VALUES (${stateId}, ${userId}, 'Pendiente', 998)`.execute(trx);

        // The `down` first: the test database already has the migration
        // applied, so the NOT NULL has to be put back by hand.
        await down(trx);
        expect(await typeColumnNullability(trx)).toBe("NO");

        // The `up` makes it nullable again: the task without type goes
        // in.
        await up(trx);
        expect(await typeColumnNullability(trx)).toBe("YES");
        const taskId = crypto.randomUUID();
        await sql`INSERT INTO task (task_id, task_user_id, task_title, task_type_id, task_tast_id)
                  VALUES (${taskId}, ${userId}, 'Sin tipo', NULL, ${stateId})`.execute(
          trx,
        );
        const stored = await sql<{ task_type_id: string | null }>`
          SELECT task_type_id FROM task WHERE task_id = ${taskId}
        `.execute(trx);
        expect(stored.rows[0]?.task_type_id).toBeNull();
      });
    });

    test("`down` leaves the column NOT NULL (the task without type does not survive)", async () => {
      await inRolledBackTransaction(async (trx) => {
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010c-${Date.now()}-${Math.random()}@example.com`}, 'M010C')`.execute(
          trx,
        );
        const stateId = crypto.randomUUID();
        await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                  VALUES (${stateId}, ${userId}, 'Pendiente', 997)`.execute(trx);
        const taskId = crypto.randomUUID();
        await sql`INSERT INTO task (task_id, task_user_id, task_title, task_type_id, task_tast_id)
                  VALUES (${taskId}, ${userId}, 'Sin tipo', NULL, ${stateId})`.execute(
          trx,
        );

        await down(trx);

        // The task without type does not exist any more (the old schema
        // does not admit it).
        const remaining = await sql<{ count: string }>`
          SELECT count(*)::text AS count FROM task WHERE task_id = ${taskId}
        `.execute(trx);
        expect(Number(remaining.rows[0]?.count)).toBe(0);

        // And the column is NOT NULL again.
        await expect(
          sql`INSERT INTO task (task_id, task_user_id, task_title, task_type_id, task_tast_id)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Sin tipo', NULL, ${stateId})`.execute(
            trx,
          ),
        ).rejects.toThrow();
      });
    });
  },
);
