import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/012_email_sending_queue";

/**
 * Migration `012_email_sending_queue`: las columnas que hacen que
 * `email_sending` sea una cola que se puede RECLAMAR (L10 de
 * `odd/tasks/email-queue-ses.md`).
 *
 * La migración es ADITIVA: las columnas nuevas tienen default, así que las
 * filas que ya existen y los lectores que ya existen siguen funcionando.
 * El vocabulario de `emse_status` no se renombra ni se restringe: `pending`,
 * `sent` y `failed` siguen siendo válidos y `processing` es el estado nuevo
 * de una fila reservada por un worker.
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
  "migration 012: the email queue columns (integration)",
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

    async function columnsOf(table: string): Promise<ColumnInfo[]> {
      const result = await sql<ColumnInfo>`
        SELECT column_name, data_type, is_nullable, column_default
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ${table}
      `.execute(db);
      return result.rows;
    }

    async function columnOf(name: string): Promise<ColumnInfo | undefined> {
      const columns = await columnsOf("email_sending");
      return columns.find((column) => column.column_name === name);
    }

    test("every new column exists with its type, its nullability and its default", async () => {
      expect((await columnOf("emse_kind"))).toMatchObject({
        data_type: "text",
        is_nullable: "NO",
        column_default: "'otp'::text",
      });
      expect((await columnOf("emse_priority"))).toMatchObject({
        data_type: "integer",
        is_nullable: "NO",
        column_default: "100",
      });
      expect((await columnOf("emse_attempts"))).toMatchObject({
        data_type: "integer",
        is_nullable: "NO",
        column_default: "0",
      });
      expect((await columnOf("emse_text"))).toMatchObject({
        data_type: "text",
        is_nullable: "YES",
        column_default: null,
      });
      expect((await columnOf("emse_provider_ref"))).toMatchObject({
        data_type: "text",
        is_nullable: "YES",
        column_default: null,
      });
      expect((await columnOf("emse_delivery"))).toMatchObject({
        data_type: "text",
        is_nullable: "YES",
        column_default: null,
      });
      expect((await columnOf("emse_next_attempt_at"))).toMatchObject({
        data_type: "timestamp with time zone",
        is_nullable: "YES",
        column_default: null,
      });
      expect((await columnOf("emse_lease_until"))).toMatchObject({
        data_type: "timestamp with time zone",
        is_nullable: "YES",
        column_default: null,
      });
    });

    test("the columns that existed before are untouched", async () => {
      for (const name of [
        "emse_id",
        "emse_login_id",
        "emse_from",
        "emse_to",
        "emse_subject",
        "emse_body",
        "emse_status",
        "emse_created_at",
        "emse_sent_at",
      ]) {
        expect(await columnOf(name)).toBeDefined();
      }
      // `emse_status` conserva su default y su tipo: la migración no
      // renombra ni restringe los valores que ya existian.
      expect((await columnOf("emse_status"))).toMatchObject({
        data_type: "text",
        is_nullable: "NO",
        column_default: "'pending'::text",
      });
    });

    test("the index that supports the claim exists and is partial", async () => {
      const result = await sql<{ indexdef: string }>`
        SELECT indexdef FROM pg_indexes
         WHERE schemaname = 'public'
           AND tablename = 'email_sending'
           AND indexname = 'idx_email_sending_claim'
      `.execute(db);

      const definition = result.rows[0]?.indexdef ?? "";
      expect(definition).toContain("emse_priority");
      expect(definition).toContain("emse_created_at");
      expect(definition).toContain("emse_status = 'pending'");
    });

    test("the status vocabulary keeps `pending`, `sent` and `failed` and adds `processing`", async () => {
      const loginId = crypto.randomUUID();
      await db
        .insertInto("login")
        .values({
          logi_id: loginId,
          logi_email: `vocab-${loginId}@example.com`,
          logi_code: "041283",
          logi_expires_at: new Date(Date.now() + 600_000),
          logi_attempts: 0,
        })
        .execute();

      for (const status of ["pending", "processing", "sent", "failed"]) {
        const id = crypto.randomUUID();
        await sql`
          INSERT INTO email_sending (
            emse_id, emse_login_id, emse_from, emse_to, emse_subject, emse_body,
            emse_status
          ) VALUES (
            ${id}, ${loginId}, 'auth@crmhome.app', 'user@example.com',
            'Tu codigo', '<p>041283</p>', ${status}
          )
        `.execute(db);
      }
    });

    test("`up` is idempotent", async () => {
      await up(db as unknown as Kysely<unknown>);
      await up(db as unknown as Kysely<unknown>);

      expect(await columnOf("emse_kind")).toBeDefined();
      expect(await columnOf("emse_lease_until")).toBeDefined();
    });

    test("`down` drops the new columns and `up` brings them back", async () => {
      try {
        await db.transaction().execute(async (trx) => {
          await down(trx as unknown as Transaction<unknown>);

          const afterDown = await sql<{ column_name: string }>`
            SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'email_sending'
               AND column_name = 'emse_kind'
          `.execute(trx);
          expect(afterDown.rows).toHaveLength(0);

          await up(trx as unknown as Transaction<unknown>);

          const afterUp = await sql<{ column_name: string }>`
            SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'email_sending'
               AND column_name = 'emse_kind'
          `.execute(trx);
          expect(afterUp.rows).toHaveLength(1);

          throw new RollbackTransaction();
        });
      } catch (error) {
        if (error instanceof RollbackTransaction) return;
        throw error;
      }
    });
  },
);
