import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { KyselyEmailSendingRepository } from "./email-sending-repository";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/013_email_sending_max_attempts";

/**
 * El presupuesto de intentos POR FILA (S6 de `odd/tasks/email-queue-ses.md`).
 *
 * La tabla de políticas declara cuántos intentos tiene cada kind, pero el
 * worker no puede aprender kinds: el presupuesto viaja con la fila, en la
 * columna `emse_max_attempts`.
 *
 * La migración es ADITIVA e IDEMPOTENTE: las filas que ya existen reciben
 * el default (el tope global de hoy) y el `up` se puede correr otra vez.
 */

/** Signal to abort a transaction: Kysely rolls back when the callback throws. */
class RollbackTransaction extends Error {}

interface ColumnInfo {
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
}

describeIntegration(
  "migration 013: el presupuesto de intentos de la fila (integration)",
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

    beforeEach(async () => {
      await db.deleteFrom("email_sending").execute();
    });

    async function columnOf(name: string): Promise<ColumnInfo | undefined> {
      const result = await sql<ColumnInfo>`
        SELECT column_name, data_type, is_nullable, column_default
          FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'email_sending'
           AND column_name = ${name}
      `.execute(db);
      return result.rows[0];
    }

    /** Un login es obligatorio: `email_sending.emse_login_id` es FK a `login`. */
    async function seedLogin(): Promise<string> {
      const id = crypto.randomUUID();
      await db
        .insertInto("login")
        .values({
          logi_id: id,
          logi_email: `budget-${id}@example.com`,
          logi_code: "041283",
          logi_expires_at: new Date(Date.now() + 600_000),
          logi_attempts: 0,
        })
        .execute();
      return id;
    }

    test("la columna existe con su tipo, su nullability y su default", async () => {
      expect(await columnOf("emse_max_attempts")).toMatchObject({
        data_type: "integer",
        is_nullable: "NO",
        column_default: "5",
      });
    });

    test("una fila que no dice nada recibe el default", async () => {
      const loginId = await seedLogin();
      const id = crypto.randomUUID();
      await sql`
        INSERT INTO email_sending (
          emse_id, emse_login_id, emse_from, emse_to, emse_subject, emse_body,
          emse_status
        ) VALUES (
          ${id}, ${loginId}, 'auth@crmhome.app', 'user@example.com',
          'Tu codigo', '<p>041283</p>', 'pending'
        )
      `.execute(db);

      const result = await sql<{ emse_max_attempts: number }>`
        SELECT emse_max_attempts FROM email_sending WHERE emse_id = ${id}
      `.execute(db);

      expect(result.rows[0]?.emse_max_attempts).toBe(5);
    });

    test("`up` es idempotente", async () => {
      await up(db as unknown as Kysely<unknown>);
      await up(db as unknown as Kysely<unknown>);

      expect(await columnOf("emse_max_attempts")).toMatchObject({
        data_type: "integer",
        is_nullable: "NO",
        column_default: "5",
      });
    });

    test("`down` dropea la columna y `up` la vuelve a crear", async () => {
      try {
        await db.transaction().execute(async (trx) => {
          await down(trx as unknown as Transaction<unknown>);

          const afterDown = await sql<{ column_name: string }>`
            SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'email_sending'
               AND column_name = 'emse_max_attempts'
          `.execute(trx);
          expect(afterDown.rows).toHaveLength(0);

          await up(trx as unknown as Transaction<unknown>);

          const afterUp = await sql<{ column_name: string }>`
            SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'email_sending'
               AND column_name = 'emse_max_attempts'
          `.execute(trx);
          expect(afterUp.rows).toHaveLength(1);

          throw new RollbackTransaction();
        });
      } catch (error) {
        if (error instanceof RollbackTransaction) return;
        throw error;
      }
    });

    test("el repositorio escribe el presupuesto de la fila y lo devuelve en el reclamo", async () => {
      const loginId = await seedLogin();
      const repository = new KyselyEmailSendingRepository(db);
      const id = crypto.randomUUID();

      await repository.create({
        id,
        from: "auth@crmhome.app",
        to: "user@example.com",
        subject: "Tu codigo",
        body: "<p>041283</p>",
        loginId,
        status: "pending",
        createdAt: new Date(),
        maxAttempts: 3,
      });

      const stored = await sql<{ emse_max_attempts: number }>`
        SELECT emse_max_attempts FROM email_sending WHERE emse_id = ${id}
      `.execute(db);
      expect(stored.rows[0]?.emse_max_attempts).toBe(3);

      const claimed = await repository.claimBatch({
        limit: 10,
        leaseMs: 60_000,
      });
      const row = claimed.find((claimedRow) => claimedRow.id === id);
      expect(row?.maxAttempts).toBe(3);
    });

    test("una fila sin presupuesto escribe el default", async () => {
      const loginId = await seedLogin();
      const repository = new KyselyEmailSendingRepository(db);
      const id = crypto.randomUUID();

      await repository.create({
        id,
        from: "auth@crmhome.app",
        to: "user@example.com",
        subject: "Tu codigo",
        body: "<p>041283</p>",
        loginId,
        status: "pending",
        createdAt: new Date(),
      });

      const stored = await sql<{ emse_max_attempts: number }>`
        SELECT emse_max_attempts FROM email_sending WHERE emse_id = ${id}
      `.execute(db);
      expect(stored.rows[0]?.emse_max_attempts).toBe(5);
    });
  },
);
