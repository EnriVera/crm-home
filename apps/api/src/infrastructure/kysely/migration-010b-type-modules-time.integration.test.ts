import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Transaction } from "kysely";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/010b_type_modules_time";

/**
 * Señal interna para abortar la transacción de una prueba: Kysely hace
 * rollback cuando el callback lanza, y commit cuando termina bien.
 */
class RollbackTransaction extends Error {}

/**
 * El set cerrado de `types.type_modules` (S4: una palabra, un significado).
 *
 * `schedules` significaba el TIMER —el tipo "Evento" que siembra el
 * usuario lo lleva— y `time` no existía. La migración 010b cambia el
 * CHECK `type_modules_in_closed_set` para que el módulo del timer sea
 * `time`, y renombra las filas que llevan `schedules`.
 *
 * Lo que se prueba acá es el COMPORTAMIENTO observable de la base:
 *   1. el set cerrado acepta `time` (el módulo del timer),
 *   2. el set cerrado rechaza `schedules` (esa palabra ya no es un
 *      módulo: `schedules` es el namespace de las reglas recurrentes, que
 *      todavía no tienen tipos),
 *   3. las filas que llevaban `schedules` quedan con `time`, y las que no
 *      lo llevaban quedan como estaban.
 */
describeIntegration(
  "migración 010b: el módulo del timer es `time` (integration)",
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

    test("el set cerrado acepta `time` (el módulo del timer)", async () => {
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

    test("el set cerrado rechaza `schedules` (esa palabra ya no es un módulo)", async () => {
      const userId = await seedUser();

      await expect(
        sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
              VALUES (${crypto.randomUUID()}, ${userId}, 'Evento viejo', '{schedules}')`.execute(
          db,
        ),
      ).rejects.toThrow();
    });

    test("la fila que llevaba `schedules` queda con `time` y las demás no se tocan", async () => {
      // Todo corre dentro de una transacción que se hace rollback: el
      // estado de la base de test queda como estaba (con la migración
      // ya aplicada).
      await inRolledBackTransaction(async (trx) => {
        // Estado previo a la migración: la constraint vieja (que acepta
        // `schedules`) y dos filas — la del timer y una de tareas.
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
        // La fila del timer cambia de módulo...
        expect(timerRow?.type_modules).toEqual(["time"]);
        // ...y la que no lo llevaba queda exactamente como estaba.
        expect(taskRow?.type_modules).toEqual(["tasks"]);
      });
    });

    test("`up` es idempotente: aplicarlo dos veces deja el mismo estado", async () => {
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

    test("`down` devuelve el set cerrado y las filas a `schedules`", async () => {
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
        // Con el set viejo, `schedules` vuelve a ser un módulo válido.
        await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
                  VALUES (${crypto.randomUUID()}, ${userId}, 'Evento viejo', '{schedules}')`.execute(
          trx,
        );
      });
    });

    /**
     * El invariante de la tabla entera: después de la migración, NINGUNA fila
     * puede violar la constraint nueva. Es la pregunta que decide si la
     * migración es segura: el set nuevo es el viejo menos `schedules` más
     * `time`, así que la única fila que podría quedar afuera es la que
     * conserve `schedules` — y el backfill cubre toda fila que lo tenga.
     */
    test("ninguna fila de la tabla viola el set cerrado nuevo", async () => {
      await inRolledBackTransaction(async (tx) => {
        const userId = crypto.randomUUID();
        await sql`INSERT INTO "user" (user_id, user_email, user_name)
                  VALUES (${userId}, ${`m010b-all-${Date.now()}@example.com`}, 'M010B')`.execute(
          tx,
        );
        // La base de test ya tiene la migración aplicada: hay que volver al
        // set viejo (`down`) para poder sembrar filas con `schedules`, que es
        // justo lo que la migración tiene que encontrar.
        await down(tx);
        // Una fila de cada módulo del set viejo, y una sin módulos.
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

        // Y la fila que llevaba `schedules` quedó con `time`.
        const renamed = await sql<{ type_modules: string[] }>`
          SELECT type_modules FROM types
           WHERE type_name = 'Evento' AND type_user_id = ${userId}
        `.execute(tx);
        expect(renamed.rows[0]?.type_modules).toEqual(["time"]);
      });
    });

  },
);
