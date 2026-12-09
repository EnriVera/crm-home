import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { KyselyEmailSendingRepository } from "./email-sending-repository";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";

/**
 * La RETENCIÓN de la cola de emails (T7 de `odd/tasks/email-queue-ses.md`).
 *
 * `email_sending` crecía sin purga y el cuerpo de la fila guardaba el código
 * OTP en claro. La pasada borra el contenido de las filas terminales viejas
 * y, más adelante, la fila entera. Solo toca filas TERMINALES (`sent`,
 * `failed`): una fila `pending` o `processing` no se toca nunca, por vieja
 * que sea.
 *
 * Test de integración: necesita una base Postgres (la de test, con el
 * guardarraíl de `test-db.ts`). Corre con `TEST_DATABASE_URL` seteada.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Las dos ventanas con las que trabaja la mayoría de los casos. */
const RETENTION = { contentTtlMs: HOUR, rowTtlMs: 30 * DAY };

interface RowContent {
  emse_status: string;
  emse_body: string;
  emse_text: string | null;
  emse_sent_at: Date | null;
}

describeIntegration(
  "KyselyEmailSendingRepository: la retención de la cola (integration)",
  () => {
    let db: Database;
    let repository: KyselyEmailSendingRepository;

    beforeAll(async () => {
      db = await openTestDatabase();
      repository = new KyselyEmailSendingRepository(db);
    });

    afterAll(async () => {
      if (!db) return;
      await cleanupAuthTables(db);
      await db.destroy();
    });

    beforeEach(async () => {
      await db.deleteFrom("email_sending").execute();
    });

    /** Un login es obligatorio: `email_sending.emse_login_id` es FK a `login`. */
    async function seedLogin(): Promise<string> {
      const id = crypto.randomUUID();
      await db
        .insertInto("login")
        .values({
          logi_id: id,
          logi_email: `retention-${id}@example.com`,
          logi_code: "041283",
          logi_expires_at: new Date(Date.now() + 600_000),
          logi_attempts: 0,
        })
        .execute();
      return id;
    }

    async function seedRow(options: {
      loginId: string;
      status?: string;
      createdAt?: Date;
      sentAt?: Date | null;
      body?: string;
      text?: string | null;
      leaseUntil?: Date | null;
      nextAttemptAt?: Date | null;
    }): Promise<string> {
      const id = crypto.randomUUID();
      await sql`
        INSERT INTO email_sending (
          emse_id, emse_login_id, emse_from, emse_to, emse_subject, emse_body,
          emse_text, emse_status, emse_created_at, emse_sent_at,
          emse_next_attempt_at, emse_lease_until
        ) VALUES (
          ${id}, ${options.loginId}, 'auth@crmhome.app', 'user@example.com',
          'Tu codigo', ${options.body ?? "<p>041283</p>"},
          ${options.text ?? "Codigo: 041283"},
          ${options.status ?? "pending"},
          ${options.createdAt ?? new Date()}, ${options.sentAt ?? null},
          ${options.nextAttemptAt ?? null}, ${options.leaseUntil ?? null}
        )
      `.execute(db);
      return id;
    }

    async function exists(id: string): Promise<boolean> {
      const result = await sql<{ emse_id: string }>`
        SELECT emse_id FROM email_sending WHERE emse_id = ${id}
      `.execute(db);
      return result.rows.length > 0;
    }

    async function readRow(id: string): Promise<RowContent> {
      const result = await sql<RowContent>`
        SELECT emse_status, emse_body, emse_text, emse_sent_at
          FROM email_sending
         WHERE emse_id = ${id}
      `.execute(db);
      return result.rows[0]!;
    }

    test("una fila terminal mas vieja que la ventana larga se borra y la mas joven no", async () => {
      const loginId = await seedLogin();
      const old = await seedRow({
        loginId,
        status: "sent",
        createdAt: new Date(Date.now() - 40 * DAY),
        sentAt: new Date(Date.now() - 40 * DAY),
      });
      const young = await seedRow({
        loginId,
        status: "sent",
        createdAt: new Date(Date.now() - 2 * DAY),
        sentAt: new Date(Date.now() - 2 * DAY),
      });

      const purge = await repository.purgeExpired(RETENTION);

      expect(purge.deleted).toBe(1);
      expect(await exists(old)).toBe(false);
      expect(await exists(young)).toBe(true);
    });

    test("una fila failed mas vieja que la ventana larga tambien se borra", async () => {
      const loginId = await seedLogin();
      const old = await seedRow({
        loginId,
        status: "failed",
        createdAt: new Date(Date.now() - 40 * DAY),
      });

      const purge = await repository.purgeExpired(RETENTION);

      expect(purge.deleted).toBe(1);
      expect(await exists(old)).toBe(false);
    });

    test("el contenido de una fila terminal se borra en la ventana corta y la fila sobrevive", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({
        loginId,
        status: "sent",
        createdAt: new Date(Date.now() - 2 * HOUR),
        sentAt: new Date(Date.now() - 2 * HOUR),
      });

      const purge = await repository.purgeExpired(RETENTION);

      expect(purge.cleared).toBe(1);
      expect(purge.deleted).toBe(0);
      expect(await exists(id)).toBe(true);
      const row = await readRow(id);
      expect(row.emse_body).toBe("");
      expect(row.emse_text).toBeNull();
      // El estado de la cola no se toca: la fila terminal sigue terminal.
      expect(row.emse_status).toBe("sent");
    });

    test("una fila terminal reciente conserva su contenido", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({
        loginId,
        status: "sent",
        createdAt: new Date(Date.now() - 5 * 60_000),
        sentAt: new Date(Date.now() - 5 * 60_000),
      });

      const purge = await repository.purgeExpired(RETENTION);

      expect(purge.cleared).toBe(0);
      const row = await readRow(id);
      expect(row.emse_body).toBe("<p>041283</p>");
      expect(row.emse_text).toBe("Codigo: 041283");
    });

    test("una fila pending y una processing no se tocan a ninguna edad", async () => {
      const loginId = await seedLogin();
      const pending = await seedRow({
        loginId,
        status: "pending",
        createdAt: new Date(Date.now() - 400 * DAY),
      });
      const processing = await seedRow({
        loginId,
        status: "processing",
        createdAt: new Date(Date.now() - 400 * DAY),
        leaseUntil: new Date(Date.now() + HOUR),
      });

      // Ventanas de un milisegundo: todo lo terminal se va de una.
      const purge = await repository.purgeExpired({
        contentTtlMs: 1,
        rowTtlMs: 1,
      });

      expect(purge.cleared).toBe(0);
      expect(purge.deleted).toBe(0);
      expect(await exists(pending)).toBe(true);
      expect(await exists(processing)).toBe(true);
      expect((await readRow(pending)).emse_body).toBe("<p>041283</p>");
      expect((await readRow(processing)).emse_body).toBe("<p>041283</p>");
      expect((await readRow(pending)).emse_status).toBe("pending");
      expect((await readRow(processing)).emse_status).toBe("processing");
    });

    test("la edad de la cola y los contadores salen de las filas que existen", async () => {
      const loginId = await seedLogin();
      await seedRow({
        loginId,
        status: "pending",
        createdAt: new Date(Date.now() - 10 * 60_000),
      });
      // Reclamable o no: `pending` de todos modos, pero no es la mas vieja
      // que se pueda reclamar.
      await seedRow({
        loginId,
        status: "pending",
        createdAt: new Date(Date.now() - 5 * 60_000),
        nextAttemptAt: new Date(Date.now() + HOUR),
      });
      await seedRow({
        loginId,
        status: "processing",
        createdAt: new Date(Date.now() - 60_000),
        leaseUntil: new Date(Date.now() + HOUR),
      });
      await seedRow({
        loginId,
        status: "failed",
        createdAt: new Date(Date.now() - 60_000),
      });

      const stats = await repository.queueStats();

      expect(stats.pending).toBe(2);
      expect(stats.processing).toBe(1);
      expect(stats.failed).toBe(1);
      // La mas vieja RECLAMABLE tiene 10 minutos: la de 5 minutos todavia
      // esta en el backoff.
      expect(stats.oldestClaimableAgeMs).toBeGreaterThan(10 * 60_000 - 30_000);
      expect(stats.oldestClaimableAgeMs).toBeLessThan(10 * 60_000 + 60_000);
    });

    test("sin filas reclamables la edad de la cola es cero", async () => {
      const loginId = await seedLogin();
      await seedRow({
        loginId,
        status: "pending",
        createdAt: new Date(Date.now() - 5 * 60_000),
        nextAttemptAt: new Date(Date.now() + HOUR),
      });

      const stats = await repository.queueStats();

      expect(stats.oldestClaimableAgeMs).toBe(0);
      expect(stats.pending).toBe(1);
    });

    test("la pasada no toca la fila que un worker tiene reservada", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      // El worker la reclamo: la fila esta `processing` con su lease.
      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(claimed).toHaveLength(1);

      const purge = await repository.purgeExpired({
        contentTtlMs: 1,
        rowTtlMs: 1,
      });

      expect(purge.deleted).toBe(0);
      expect(await exists(id)).toBe(true);
      expect((await readRow(id)).emse_status).toBe("processing");
    });

    test("el cierre de una fila que la pasada borro no rompe el drenaje", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({
        loginId,
        status: "sent",
        createdAt: new Date(Date.now() - 40 * DAY),
        sentAt: new Date(Date.now() - 40 * DAY),
      });

      await repository.purgeExpired(RETENTION);
      expect(await exists(id)).toBe(false);

      // El worker cierra una fila que ya no esta: el cierre no tira y no
      // resucita la fila.
      await repository.markSentBatch([
        { id, leaseUntil: new Date(Date.now() + HOUR), providerRef: "ses-1" },
      ]);

      expect(await exists(id)).toBe(false);
    });
  },
);
