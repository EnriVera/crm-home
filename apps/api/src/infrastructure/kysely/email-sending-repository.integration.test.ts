import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { KyselyEmailSendingRepository } from "./email-sending-repository";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";

/**
 * El reclamo ATÓMICO de la cola de emails (S3 de `odd/tasks/email-queue-ses.md`).
 *
 * La invariante que el drain viejo no tenía: dos workers (en el mismo
 * proceso o en procesos distintos) NUNCA devuelven la misma fila, y la fila
 * de un worker que se murió queda reclamable otra vez (el lease expirado se
 * libera).
 *
 * Test de integración: necesita una base Postgres (la de test, con el
 * guardarraíl de `test-db.ts`). Corre con `TEST_DATABASE_URL` seteada.
 */

interface RowState {
  emse_status: string;
  emse_lease_until: Date | null;
  emse_attempts: number;
  emse_kind: string;
  emse_priority: number;
  emse_text: string | null;
  emse_provider_ref: string | null;
  emse_sent_at: Date | null;
  emse_next_attempt_at: Date | null;
  emse_delivery: string | null;
}

describeIntegration(
  "KyselyEmailSendingRepository: the atomic claim (integration)",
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
          logi_email: `claim-${id}@example.com`,
          logi_code: "041283",
          logi_expires_at: new Date(Date.now() + 600_000),
          logi_attempts: 0,
        })
        .execute();
      return id;
    }

    /** Inserta una fila de la cola con el estado exacto que el test necesita. */
    async function seedRow(options: {
      loginId: string;
      id?: string;
      status?: string;
      priority?: number;
      createdAt?: Date;
      nextAttemptAt?: Date | null;
      leaseUntil?: Date | null;
    }): Promise<string> {
      const id = options.id ?? crypto.randomUUID();
      await sql`
        INSERT INTO email_sending (
          emse_id, emse_login_id, emse_from, emse_to, emse_subject, emse_body,
          emse_status, emse_created_at, emse_priority, emse_next_attempt_at,
          emse_lease_until
        ) VALUES (
          ${id}, ${options.loginId}, 'auth@crmhome.app', 'user@example.com',
          'Tu codigo', '<p>041283</p>', ${options.status ?? "pending"},
          ${options.createdAt ?? new Date()}, ${options.priority ?? 100},
          ${options.nextAttemptAt ?? null}, ${options.leaseUntil ?? null}
        )
      `.execute(db);
      return id;
    }

    async function readRow(id: string): Promise<RowState> {
      const result = await sql<RowState>`
        SELECT emse_status, emse_lease_until, emse_attempts, emse_kind,
               emse_priority, emse_text, emse_provider_ref, emse_sent_at,
               emse_next_attempt_at, emse_delivery
          FROM email_sending
         WHERE emse_id = ${id}
      `.execute(db);
      return result.rows[0]!;
    }

    test("two claims never return the same row", async () => {
      const loginId = await seedLogin();
      const seeded: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        seeded.push(await seedRow({ loginId }));
      }

      // Dos workers distintos (dos instancias del repositorio) reclaman al
      // mismo tiempo.
      const otherWorker = new KyselyEmailSendingRepository(db);
      const [first, second] = await Promise.all([
        repository.claimBatch({ limit: 2, leaseMs: 60_000 }),
        otherWorker.claimBatch({ limit: 2, leaseMs: 60_000 }),
      ]);

      const firstIds = first.map((message) => message.id);
      const secondIds = second.map((message) => message.id);

      expect(firstIds).toHaveLength(2);
      expect(secondIds).toHaveLength(2);
      // La invariante: ningún id en las dos listas.
      expect(firstIds.filter((id) => secondIds.includes(id))).toEqual([]);
      expect(new Set([...firstIds, ...secondIds]).size).toBe(4);
      // Las cuatro filas quedaron reservadas.
      for (const id of seeded) {
        expect((await readRow(id)).emse_status).toBe("processing");
      }
    });

    test("many workers at the same time claim each row exactly once", async () => {
      const loginId = await seedLogin();
      const seeded: string[] = [];
      for (let index = 0; index < 8; index += 1) {
        seeded.push(await seedRow({ loginId }));
      }

      const workers = Array.from(
        { length: 8 },
        () => new KyselyEmailSendingRepository(db),
      );
      const batches = await Promise.all(
        workers.map((worker) => worker.claimBatch({ limit: 1, leaseMs: 60_000 })),
      );

      const claimedIds = batches.flatMap((batch) => batch.map((m) => m.id));
      // Cada fila fue reclamada por UN worker y cada worker sacó UNA fila.
      expect(claimedIds).toHaveLength(8);
      expect(new Set(claimedIds).size).toBe(8);
      expect(new Set(claimedIds)).toEqual(new Set(seeded));
      for (const batch of batches) {
        expect(batch).toHaveLength(1);
      }
    });

    test("a sequential claim never returns a reserved row", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const first = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(first.map((message) => message.id)).toEqual([id]);

      const second = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(second).toEqual([]);
    });

    test("the claim reserves the row with a lease and counts the attempt", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });

      expect(claimed).toHaveLength(1);
      expect(claimed[0]!.status).toBe("processing");
      expect(claimed[0]!.leaseUntil).toBeInstanceOf(Date);
      expect(claimed[0]!.attempts).toBe(1);

      const row = await readRow(id);
      expect(row.emse_status).toBe("processing");
      expect(row.emse_lease_until).toBeInstanceOf(Date);
      expect(row.emse_attempts).toBe(1);
    });

    test("an expired lease is released back to pending", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      // Un worker que se murió: la fila quedó en `processing` con el lease
      // vencido.
      await sql`
        UPDATE email_sending
           SET emse_status = 'processing',
               emse_lease_until = NOW() - INTERVAL '1 minute'
         WHERE emse_id = ${id}
      `.execute(db);

      const released = await repository.releaseExpiredLeases();

      expect(released).toBe(1);
      const row = await readRow(id);
      expect(row.emse_status).toBe("pending");
      expect(row.emse_lease_until).toBeNull();
      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(claimed.map((message) => message.id)).toEqual([id]);
    });

    test("a lease that has not expired is NOT released", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      await sql`
        UPDATE email_sending
           SET emse_status = 'processing',
               emse_lease_until = NOW() + INTERVAL '1 hour'
         WHERE emse_id = ${id}
      `.execute(db);

      const released = await repository.releaseExpiredLeases();

      expect(released).toBe(0);
      expect((await readRow(id)).emse_status).toBe("processing");
    });

    test("the claim skips a row whose next attempt is in the future", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({
        loginId,
        nextAttemptAt: new Date(Date.now() + 3_600_000),
      });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });

      expect(claimed).toEqual([]);
      expect((await readRow(id)).emse_status).toBe("pending");
    });

    test("the claim orders by (priority, created_at)", async () => {
      const loginId = await seedLogin();
      const base = Date.now() - 10_000;
      const low = await seedRow({
        loginId,
        priority: 10,
        createdAt: new Date(base + 3_000),
      });
      const lowOlder = await seedRow({
        loginId,
        priority: 10,
        createdAt: new Date(base + 1_000),
      });
      const middle = await seedRow({
        loginId,
        priority: 10,
        createdAt: new Date(base + 2_000),
      });
      const high = await seedRow({
        loginId,
        priority: 200,
        createdAt: new Date(base),
      });

      // El ORDEN BY decide QUIÉN se reclama cuando el límite corta: las dos
      // más viejas de prioridad 10 ganan a la de prioridad 200, que es más
      // vieja. El orden en que Postgres DEVUELVE las filas no está
      // garantizado (el `RETURNING` del UPDATE no hereda el orden del CTE),
      // así que se compara el conjunto.
      const claimed = await repository.claimBatch({ limit: 2, leaseMs: 60_000 });

      expect(claimed.map((message) => message.id).sort()).toEqual(
        [lowOlder, middle].sort(),
      );

      // Las dos que quedaron libres se reclaman después.
      const all = await new KyselyEmailSendingRepository(db).claimBatch({
        limit: 10,
        leaseMs: 60_000,
      });
      expect(all.map((message) => message.id).sort()).toEqual(
        [low, high].sort(),
      );
    });

    test("the claim honours the limit", async () => {
      const loginId = await seedLogin();
      for (let index = 0; index < 3; index += 1) {
        await seedRow({ loginId });
      }

      const claimed = await repository.claimBatch({ limit: 2, leaseMs: 60_000 });

      expect(claimed).toHaveLength(2);
    });

    test("markSentBatch marks the rows as sent and records the provider ref", async () => {
      const loginId = await seedLogin();
      const first = await seedRow({ loginId });
      const second = await seedRow({ loginId });

      // El cierre solo aplica sobre las filas que el worker tiene reservadas:
      // hay que reclamar primero (el lease es el token de propiedad).
      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(claimed).toHaveLength(2);

      await repository.markSentBatch(
        claimed.map((message) => ({
          id: message.id,
          leaseUntil: message.leaseUntil!,
          providerRef: "ses-message-id",
        })),
      );

      for (const id of [first, second]) {
        const row = await readRow(id);
        expect(row.emse_status).toBe("sent");
        expect(row.emse_provider_ref).toBe("ses-message-id");
        expect(row.emse_sent_at).toBeInstanceOf(Date);
        expect(row.emse_lease_until).toBeNull();
      }
    });

    test("markSentBatch records the provider ref of EACH row", async () => {
      const loginId = await seedLogin();
      await seedRow({ loginId });
      await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(claimed).toHaveLength(2);

      await repository.markSentBatch([
        { id: claimed[0]!.id, leaseUntil: claimed[0]!.leaseUntil!, providerRef: "ref-1" },
        { id: claimed[1]!.id, leaseUntil: claimed[1]!.leaseUntil!, providerRef: "ref-2" },
      ]);

      expect((await readRow(claimed[0]!.id)).emse_provider_ref).toBe("ref-1");
      expect((await readRow(claimed[1]!.id)).emse_provider_ref).toBe("ref-2");
    });

    test("markFailedBatch marks the rows as failed", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      await repository.markFailedBatch([
        { id: claimed[0]!.id, leaseUntil: claimed[0]!.leaseUntil! },
      ]);

      const row = await readRow(id);
      expect(row.emse_status).toBe("failed");
      expect(row.emse_lease_until).toBeNull();
    });

    test("scheduleRetryBatch puts the row back in pending with the backoff", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      const nextAttemptAt = new Date(Date.now() + 30_000);

      await repository.scheduleRetryBatch([
        {
          id: claimed[0]!.id,
          leaseUntil: claimed[0]!.leaseUntil!,
          nextAttemptAt,
        },
      ]);

      const row = await readRow(id);
      expect(row.emse_status).toBe("pending");
      expect(row.emse_lease_until).toBeNull();
      expect(row.emse_next_attempt_at).toBeInstanceOf(Date);
      // Y todavía NO es reclamable: el backoff manda.
      const claimedAgain = await repository.claimBatch({
        limit: 5,
        leaseMs: 60_000,
      });
      expect(claimedAgain).toEqual([]);
    });

    test("create() without kind, priority nor text keeps today's behaviour", async () => {
      const loginId = await seedLogin();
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

      const row = await readRow(id);
      expect(row.emse_kind).toBe("otp");
      expect(row.emse_priority).toBe(100);
      expect(row.emse_text).toBeNull();
      expect(row.emse_status).toBe("pending");
    });

    test("create() stores the kind, the priority and the text when they are given", async () => {
      const loginId = await seedLogin();
      const id = crypto.randomUUID();

      await repository.create({
        id,
        from: "auth@crmhome.app",
        to: "user@example.com",
        subject: "Tus tareas",
        body: "<p>tareas</p>",
        loginId,
        status: "pending",
        createdAt: new Date(),
        kind: "tasks",
        priority: 5,
        text: "Tus tareas de hoy",
      });

      const row = await readRow(id);
      expect(row.emse_kind).toBe("tasks");
      expect(row.emse_priority).toBe(5);
      expect(row.emse_text).toBe("Tus tareas de hoy");
    });

    test("la referencia del proveedor llega a la fila y el evento la encuentra", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      await repository.markSentBatch([
        {
          id: claimed[0]!.id,
          leaseUntil: claimed[0]!.leaseUntil!,
          providerRef: "ses-message-1",
        },
      ]);

      expect((await readRow(id)).emse_provider_ref).toBe("ses-message-1");

      const matched = await repository.recordDeliveryOutcome({
        providerRef: "ses-message-1",
        delivery: "delivered",
      });
      expect(matched).toBe(true);

      const row = await readRow(id);
      expect(row.emse_delivery).toBe("delivered");
      // Lo que reportó el proveedor NO es el estado de nuestra cola: una
      // demora no devuelve la fila a `pending`.
      expect(row.emse_status).toBe("sent");
    });

    test("una referencia que no existe se ignora y se avisa que no se encontró", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const matched = await repository.recordDeliveryOutcome({
        providerRef: "referencia-que-no-existe",
        delivery: "bounced",
      });

      expect(matched).toBe(false);
      expect((await readRow(id)).emse_delivery).toBeNull();
    });

    test("PRESERVE: el reclamo sigue viendo solo las filas que se pueden reclamar", async () => {
      const loginId = await seedLogin();
      const base = Date.now() - 10_000;
      const oldest = await seedRow({
        loginId,
        createdAt: new Date(base),
      });
      const newest = await seedRow({
        loginId,
        createdAt: new Date(base + 1_000),
      });
      await seedRow({ loginId, status: "sent" });

      const claimed = await repository.claimBatch({ limit: 10, leaseMs: 60_000 });

      expect(claimed.map((message) => message.id)).toEqual([oldest, newest]);
      expect(claimed.every((message) => message.status === "processing")).toBe(
        true,
      );
    });
  },
);
