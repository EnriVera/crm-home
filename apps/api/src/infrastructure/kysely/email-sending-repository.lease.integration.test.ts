import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql, type Kysely } from "kysely";
import type { Transaction } from "../../domain/ports/transaction";
import { drainEmailSending } from "../email/drain-email-sending";
import { KyselyEmailSendingRepository } from "./email-sending-repository";
import { cleanupAuthTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database, DatabaseSchema } from "./database";

/**
 * El CICLO DE VIDA DEL LEASE (regresión de la verificación de T2).
 *
 * Los cinco casos de acá son los que la verificación encontró rotos en
 * `fed3c20`:
 *
 * 1. muchos workers reclaman cada fila una sola vez (la invariante del
 *    reclamo atómico);
 * 2. el worker que PERDIÓ la fila (se le venció el lease y otro worker la
 *    reclamó) NO puede cerrarla: sin un token de propiedad, su cierre
 *    tardío pisaba la fila del otro worker;
 * 3. `markFailedBatch` NO pisa una fila que ya está `sent`;
 * 4. una fila en `processing` sin lease (la que dejó un worker muerto, o
 *    una creada así a mano) siempre puede volver a la cola: con el filtro
 *    `lease_until IS NOT NULL` quedaba trabada para siempre;
 * 5. el lease se mide con el reloj de pared (`clock_timestamp()`), no con
 *    el inicio de la transacción (`NOW()`): un reclamo dentro de una
 *    transacción larga no puede comprometer un lease ya vencido.
 *
 * Es un test de integración: necesita una base Postgres (la de test, con el
 * guardarraíl de `test-db.ts`). Corre con `TEST_DATABASE_URL` seteada.
 */

interface RowState {
  emse_status: string;
  emse_lease_until: Date | null;
  emse_attempts: number;
  emse_provider_ref: string | null;
}

describeIntegration(
  "KyselyEmailSendingRepository: the lease lifecycle (integration)",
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
          logi_email: `lease-${id}@example.com`,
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
      leaseUntil?: Date | null;
    }): Promise<string> {
      const id = options.id ?? crypto.randomUUID();
      await sql`
        INSERT INTO email_sending (
          emse_id, emse_login_id, emse_from, emse_to, emse_subject, emse_body,
          emse_status, emse_created_at, emse_lease_until
        ) VALUES (
          ${id}, ${options.loginId}, 'auth@crmhome.app', 'user@example.com',
          'Tu codigo', '<p>041283</p>', ${options.status ?? "pending"},
          ${new Date()}, ${options.leaseUntil ?? null}
        )
      `.execute(db);
      return id;
    }

    async function readRow(
      id: string,
      trx?: Kysely<DatabaseSchema>,
    ): Promise<RowState> {
      const result = await sql<RowState>`
        SELECT emse_status, emse_lease_until, emse_attempts, emse_provider_ref
          FROM email_sending
         WHERE emse_id = ${id}
      `.execute(trx ?? db);
      return result.rows[0]!;
    }

    test("many workers claim each row exactly once", async () => {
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
      expect(claimedIds).toHaveLength(8);
      expect(new Set(claimedIds).size).toBe(8);
      expect(new Set(claimedIds)).toEqual(new Set(seeded));
    });

    test("the worker that lost the lease CANNOT close the row", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      // El worker A reclama la fila.
      const claimed = await repository.claimBatch({ limit: 1, leaseMs: 60_000 });
      const mine = claimed[0]!;
      expect(mine.id).toBe(id);

      // Su lease se vence y la fila vuelve a la cola.
      await sql`
        UPDATE email_sending
           SET emse_lease_until = clock_timestamp() - INTERVAL '1 minute'
         WHERE emse_id = ${id}
      `.execute(db);
      expect(await repository.releaseExpiredLeases()).toBe(1);

      // El worker B la reclama.
      const otherWorker = new KyselyEmailSendingRepository(db);
      const theirs = await otherWorker.claimBatch({ limit: 1, leaseMs: 60_000 });
      expect(theirs).toHaveLength(1);
      expect(theirs[0]!.id).toBe(id);

      // El worker A (tardío) intenta cerrar la fila: se rechaza.
      await repository.markSentBatch([
        { id: mine.id, leaseUntil: mine.leaseUntil!, providerRef: "stale-ref" },
      ]);

      const row = await readRow(id);
      expect(row.emse_status).toBe("processing");
      expect(row.emse_provider_ref).toBeNull();
      // El lease sigue siendo el del worker B.
      expect(row.emse_lease_until?.getTime()).toBe(
        theirs[0]!.leaseUntil!.getTime(),
      );

      // Y el worker B sí puede cerrarla.
      await otherWorker.markSentBatch([
        { id: theirs[0]!.id, leaseUntil: theirs[0]!.leaseUntil! },
      ]);
      expect((await readRow(id)).emse_status).toBe("sent");
    });

    test("markFailedBatch does NOT overwrite a row that is already sent", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const claimed = await repository.claimBatch({ limit: 1, leaseMs: 60_000 });
      const row = claimed[0]!;

      await repository.markSentBatch([
        { id: row.id, leaseUntil: row.leaseUntil! },
      ]);
      expect((await readRow(id)).emse_status).toBe("sent");

      // Un cierre tardío de fallida no puede pisar la fila enviada.
      await repository.markFailedBatch([
        { id: row.id, leaseUntil: row.leaseUntil! },
      ]);

      const after = await readRow(id);
      expect(after.emse_status).toBe("sent");
      expect(after.emse_lease_until).toBeNull();
    });

    test("a row stuck in 'processing' can ALWAYS be released", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId, status: "processing" });

      // Sin lease: el worker que la reservó se murió antes de anotarlo.
      expect((await readRow(id)).emse_lease_until).toBeNull();

      const released = await repository.releaseExpiredLeases();

      expect(released).toBe(1);
      expect((await readRow(id)).emse_status).toBe("pending");
      // Y vuelve a ser reclamable.
      const claimed = await repository.claimBatch({ limit: 5, leaseMs: 60_000 });
      expect(claimed.map((message) => message.id)).toEqual([id]);
    });

    test("create() refuses a row in 'processing' (that state is only reached by a claim)", async () => {
      const loginId = await seedLogin();

      await expect(
        repository.create({
          id: crypto.randomUUID(),
          from: "auth@crmhome.app",
          to: "user@example.com",
          subject: "Tu codigo",
          body: "<p>041283</p>",
          loginId,
          status: "processing",
          createdAt: new Date(),
        }),
      ).rejects.toThrow(/processing/);
    });

    test("the worker closes the rows it claimed (end to end with the real repository)", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      const sent: string[] = [];
      const result = await drainEmailSending({
        repository,
        sender: {
          async send(message) {
            sent.push(message.to);
          },
        },
        logger: { warn: () => {}, error: () => {} },
      });

      expect(result).toEqual({ processed: 1, sent: 1, failed: 0, pending: 0 });
      expect(sent).toEqual(["user@example.com"]);

      const row = await readRow(id);
      expect(row.emse_status).toBe("sent");
      expect(row.emse_lease_until).toBeNull();
    });

    test("the lease is measured from the wall clock, not from the start of the transaction", async () => {
      const loginId = await seedLogin();
      const id = await seedRow({ loginId });

      await db.transaction().execute(async (trx) => {
        // La transacción vive dos segundos: `NOW()` (el inicio de la
        // transacción) queda dos segundos atrás del reloj de pared.
        await sql`SELECT pg_sleep(2)`.execute(trx);

        const claimed = await repository.claimBatch(
          { limit: 1, leaseMs: 60_000 },
          trx as unknown as Transaction,
        );
        expect(claimed).toHaveLength(1);

        const row = await readRow(id, trx);
        const dbNow = await sql<{ now: Date }>`
          SELECT clock_timestamp() AS now
        `.execute(trx);

        // El lease está a un minuto del reloj de pared (no del inicio de la
        // transacción, que lo dejaría a 58 s).
        const delta =
          row.emse_lease_until!.getTime() - dbNow.rows[0]!.now.getTime();
        expect(delta).toBeGreaterThan(59_000);
        expect(delta).toBeLessThan(61_000);
      });
    });
  },
);
