import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Transaction } from "kysely";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/010b_type_modules_time";

/**
 * The internal signal to abort the transaction of a test: Kysely does a
 * rollback when the callback throws, and a commit when it ends well.
 */
class RollbackTransaction extends Error {}

/**
 * The closed set of `types.type_modules` (S4: one word, one meaning).
 *
 * `schedules` meant the TIMER (the type "Evento" the user seeds carries)
 * and `time` did not exist. The migration 010b changes the CHECK
 * `type_modules_in_closed_set` so that the module of the timer is `time`,
 * and it renames the rows that carry `schedules`.
 *
 * What is tested here is the observable BEHAVIOUR of the database:
 *   1. the closed set accepts `time` (the module of the timer),
 *   2. the closed set refuses `schedules` (that word is not a module any
 *      more: `schedules` is the namespace of the recurring rules, which
 *      have no types yet),
 *   3. the rows that carried `schedules` end with `time`, and the ones that
 *      did not carry it stay as they were.
 */
describeIntegration(
  "migration 010b: the module of the timer is `time` (integration)",
  () => {
    let db: Database;

    beforeAll(async () => {
      db = await openTestDatabase();
    });

    afterAll(async () => {
      if (!db) return;
      await cleanupAuthTables(db);
      await db.destroy();
    });

    async function seedUser(): Promise<string> {
      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m010b-${Date.now()}-${Math.random()}@example.com`}, 'M010B')`.execute(
        db,
      );
      return userId;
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

    test("the closed set accepts `time` (the module of the timer)", async () => {
      const userId = await seedUser();

      await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Evento', '{time}')`.execute(
        db,
      );

      const stored = await sql<{ type_modules: string[] }>`
        SELECT type_modules FROM types WHERE type_name = 'Evento'
      `.execute(db);
      expect(stored.rows[0]?.type_modules).toEqual(["time"]);
    });

    test("the closed set refuses `schedules` (that word is not a module any more)", async () => {
      const userId = await seedUser();

      await expect(
        sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
              VALUES (${crypto.randomUUID()}, ${userId}, 'Evento viejo', '{schedules}')`.execute(
          db,
        ),
      ).rejects.toThrow();
    });

    test("the row that carried `schedules` ends with `time` and the others are not touched", async () => {
      // Everything runs inside a transaction that is rolled back: the
      // state of the test database stays as it was (with the migration
      // already applied).
      await inRolledBackTransaction(async (trx) => {
        // State before the migration: the old constraint (the one that
        // accepts `schedules`) and two rows, the timer one and one of
        // tasks.
        await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS type_modules_in_closed_set`.execute(
          trx,
        );
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010b-${Date.now()}-${Math.random()}@example.com`}, 'M010B')`.execute(
          trx,
        );
        const timerTypeId = crypto.randomUUID();
        const taskTypeId = crypto.randomUUID();
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${timerTypeId}, ${userId}, 'Evento', '{schedules}')`.execute(
          trx,
        );
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${taskTypeId}, ${userId}, 'Tarea', '{tasks}')`.execute(
          trx,
        );

        await up(trx);

        const rows = await sql<{ type_id: string; type_modules: string[] }>`
          SELECT type_id, type_modules FROM types WHERE type_user_id = ${userId}
        `.execute(trx);
        const timerRow = rows.rows.find((row) => row.type_id === timerTypeId);
        const taskRow = rows.rows.find((row) => row.type_id === taskTypeId);
        // The row of the timer changes of module...
        expect(timerRow?.type_modules).toEqual(["time"]);
        // ...and the one that did not carry it stays exactly as it was.
        expect(taskRow?.type_modules).toEqual(["tasks"]);
      });
    });

    test("`up` is idempotent: applying it twice leaves the same state", async () => {
      await inRolledBackTransaction(async (trx) => {
        await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS type_modules_in_closed_set`.execute(
          trx,
        );
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010b-${Date.now()}-${Math.random()}@example.com`}, 'M010B')`.execute(
          trx,
        );
        const typeId = crypto.randomUUID();
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${typeId}, ${userId}, 'Evento', '{schedules}')`.execute(
          trx,
        );

        await up(trx);
        await up(trx);

        const rows = await sql<{ type_modules: string[] }>`
          SELECT type_modules FROM types WHERE type_id = ${typeId}
        `.execute(trx);
        expect(rows.rows[0]?.type_modules).toEqual(["time"]);
        await expect(
          sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Evento viejo', '{schedules}')`.execute(
            trx,
          ),
        ).rejects.toThrow();
      });
    });

    test("`down` brings back the closed set and the rows to `schedules`", async () => {
      await inRolledBackTransaction(async (trx) => {
        await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS type_modules_in_closed_set`.execute(
          trx,
        );
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010b-${Date.now()}-${Math.random()}@example.com`}, 'M010B')`.execute(
          trx,
        );
        const typeId = crypto.randomUUID();
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${typeId}, ${userId}, 'Evento', '{time}')`.execute(trx);

        await down(trx);

        const rows = await sql<{ type_modules: string[] }>`
          SELECT type_modules FROM types WHERE type_id = ${typeId}
        `.execute(trx);
        expect(rows.rows[0]?.type_modules).toEqual(["schedules"]);
        // With the old set, `schedules` is a valid module again.
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${crypto.randomUUID()}, ${userId}, 'Evento viejo', '{schedules}')`.execute(
          trx,
        );
      });
    });

    /**
     * The invariant of the whole table: after the migration, NO row can
     * break the new constraint. It is the question that decides whether the
     * migration is safe: the new set is the old one minus `schedules` plus
     * `time`, so the only row that could be left out is the one that keeps
     * `schedules`, and the backfill covers every row that has it.
     */
    test("no row of the table breaks the new closed set", async () => {
      await inRolledBackTransaction(async (tx) => {
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010b-all-${Date.now()}@example.com`}, 'M010B')`.execute(
          tx,
        );
        // The test database already has the migration applied: it has to
        // go back to the old set (`down`) to be able to seed rows with
        // `schedules`, which is exactly what the migration has to find.
        await down(tx);
        // One row of every module of the old set, and one without
        // modules.
        for (const [name, modules] of [
          ["Evento", "{schedules}"],
          ["Tarea", "{tasks}"],
          ["Ingreso", "{incomes}"],
          ["Gasto", "{expenses}"],
          ["Todos", "{}"],
        ] as const) {
          await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                    VALUES (${crypto.randomUUID()}, ${userId}, ${name}, ${modules})`.execute(
            tx,
          );
        }

        await up(tx);

        const violators = await sql<{ count: string }>`
          SELECT count(*)::text AS count
            FROM types
           WHERE NOT (
             type_modules = '{}'
             OR type_modules <@ ARRAY['tasks','incomes','expenses','time']
           )
        `.execute(tx);
        expect(Number(violators.rows[0]?.count)).toBe(0);

        // And the row that carried `schedules` ended with `time`.
        const renamed = await sql<{ type_modules: string[] }>`
          SELECT type_modules FROM types
           WHERE type_name = 'Evento' AND type_user_id = ${userId}
        `.execute(tx);
        expect(renamed.rows[0]?.type_modules).toEqual(["time"]);
      });
    });

  },
);
