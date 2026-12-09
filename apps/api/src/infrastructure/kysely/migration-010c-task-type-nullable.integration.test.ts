import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Transaction } from "kysely";
import { cleanupAuthTables, cleanupTasksTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/010c_task_type_nullable";

/**
 * Migración `010c_task_type_nullable` — `task.task_type_id` deja de ser
 * NOT NULL (PRD-v5 §12.1-3: "el contrato lo acepta nulo, el spec decía
 * NOT NULL. Decisión v5: nullable").
 *
 * Lo que se prueba acá es el COMPORTAMIENTO observable de la base:
 *   1. una task SIN tipo se puede insertar (la columna acepta NULL),
 *   2. una task CON tipo se sigue pudiendo insertar (nada se rompió),
 *   3. `up` hace la columna nullable y `down` la vuelve NOT NULL.
 *
 * La columna conserva su nombre (`task_type_id`, sin el prefijo de la
 * tabla): PRD-v4 §13 documenta nombres que no existen y PRD-v5 §12.1-1
 * dice que el esquema real del código manda. Esta migración sólo suelta
 * el NOT NULL; no renombra nada.
 */

/**
 * Señal interna para abortar la transacción de una prueba: Kysely hace
 * rollback cuando el callback lanza, y commit cuando termina bien.
 */
class RollbackTransaction extends Error {}

describeIntegration(
  "migración 010c: `task_type_id` es nullable (integration)",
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
     * Corre el callback en una transacción que se ABORTA (rollback).
     *
     * La migración se prueba sobre una base que ya la tiene aplicada: sin
     * el rollback, el `down` de una prueba dejaría el esquema de la base
     * de test en el estado viejo y rompería las demás suites.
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

    test("una task SIN tipo se puede insertar", async () => {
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

    test("una task CON tipo se sigue pudiendo insertar", async () => {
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

    test("`up` suelta el NOT NULL y `down` lo vuelve a poner", async () => {
      await inRolledBackTransaction(async (trx) => {
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010c-${Date.now()}-${Math.random()}@example.com`}, 'M010C')`.execute(
          trx,
        );
        const stateId = crypto.randomUUID();
        await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                  VALUES (${stateId}, ${userId}, 'Pendiente', 998)`.execute(trx);

        // El `down` primero: la base de test ya tiene la migración
        // aplicada, así que el NOT NULL hay que volver a ponerlo a mano.
        await down(trx);
        expect(await typeColumnNullability(trx)).toBe("NO");

        // El `up` la vuelve nullable: la task sin tipo entra.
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

    test("`down` deja la columna NOT NULL (la task sin tipo no sobrevive)", async () => {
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

        // La task sin tipo ya no existe (el esquema viejo no la admite).
        const remaining = await sql<{ count: string }>`
          SELECT count(*)::text AS count FROM task WHERE task_id = ${taskId}
        `.execute(trx);
        expect(Number(remaining.rows[0]?.count)).toBe(0);

        // Y la columna vuelve a ser NOT NULL.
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
