import { sql } from "kysely";
import type {
  ClaimBatchOptions,
  EmailSending,
  EmailSendingRepository,
  EmailSendingStatus,
} from "../../domain/ports/email-sending-repository";
import {
  DEFAULT_EMAIL_KIND,
  DEFAULT_EMAIL_PRIORITY,
} from "../../domain/ports/email-sending-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type { Database } from "./database";

/**
 * The row of `email_sending` as Postgres returns it.
 */
interface EmailSendingRow {
  emse_id: string;
  emse_login_id: string;
  emse_from: string;
  emse_to: string;
  emse_subject: string;
  emse_body: string;
  emse_status: EmailSendingStatus;
  emse_created_at: Date;
  emse_sent_at: Date | null;
  emse_kind: string;
  emse_priority: number;
  emse_text: string | null;
  emse_provider_ref: string | null;
  emse_attempts: number;
  emse_next_attempt_at: Date | null;
  emse_lease_until: Date | null;
  emse_delivery: string | null;
}

export class KyselyEmailSendingRepository implements EmailSendingRepository {
  constructor(private readonly db: Database) {}

  async create(message: EmailSending, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    await db
      .insertInto("email_sending")
      .values({
        emse_id: message.id,
        emse_login_id: message.loginId,
        emse_from: message.from,
        emse_to: message.to,
        emse_subject: message.subject,
        emse_body: message.body,
        emse_status: message.status,
        // Omitting them keeps today's behaviour: an OTP with the default
        // priority and without a plain-text alternative.
        emse_kind: message.kind ?? DEFAULT_EMAIL_KIND,
        emse_priority: message.priority ?? DEFAULT_EMAIL_PRIORITY,
        emse_text: message.text ?? null,
      })
      .execute();
  }

  async findPending(limit: number, trx?: Transaction): Promise<EmailSending[]> {
    const db = this.resolve(trx);
    const rows = await db
      .selectFrom("email_sending")
      .select([
        "emse_id",
        "emse_login_id",
        "emse_from",
        "emse_to",
        "emse_subject",
        "emse_body",
        "emse_status",
        "emse_created_at",
        "emse_sent_at",
        "emse_kind",
        "emse_priority",
        "emse_text",
        "emse_provider_ref",
        "emse_attempts",
        "emse_next_attempt_at",
        "emse_lease_until",
        "emse_delivery",
      ])
      .where("emse_status", "=", "pending")
      .orderBy("emse_created_at", "asc")
      .limit(limit)
      .execute();

    return rows.map((row) => this.mapRow(row));
  }

  async markSent(id: string, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    await db
      .updateTable("email_sending")
      .set({ emse_status: "sent", emse_sent_at: new Date() })
      .where("emse_id", "=", id)
      .execute();
  }

  async markFailed(id: string, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    await db
      .updateTable("email_sending")
      .set({ emse_status: "failed" })
      .where("emse_id", "=", id)
      .execute();
  }

  /**
   * Reserva un lote de filas en UNA sentencia (S3).
   *
   * La sentencia es un `UPDATE ... FROM (SELECT ... FOR UPDATE SKIP LOCKED)`:
   *
   * - el `SELECT` elige las filas pendientes que ya se pueden reclamar
   *   (`emse_next_attempt_at` ausente o vencido), en el orden del reclamo
   *   (`emse_priority`, `emse_created_at`), y las BLOQUEA con `SKIP LOCKED`:
   *   un worker que encuentra la fila bloqueada la saltea en vez de esperar,
   *   así dos workers nunca se quedan con la misma fila;
   * - el `UPDATE` marca esas filas como `processing` con su lease y sube el
   *   contador de intentos.
   *
   * El `WHERE e.emse_status = 'pending'` del `UPDATE` es la red de seguridad
   * de la invariante: si otra transacción movió la fila entre el `SELECT` y
   * el `UPDATE`, Postgres re-evalúa la condición sobre la versión nueva de la
   * fila y esta NO se reclama dos veces.
   *
   * `FOR UPDATE SKIP LOCKED` requiere que la transacción no sea de lectura
   * repetible: es el comportamiento por defecto de Postgres, así que el
   * reclamo funciona con el pool de siempre.
   */
  async claimBatch(
    options: ClaimBatchOptions,
    trx?: Transaction,
  ): Promise<EmailSending[]> {
    const db = this.resolve(trx);
    const result = await sql<EmailSendingRow>`
      WITH claimed AS (
        SELECT emse_id
          FROM email_sending
         WHERE emse_status = 'pending'
           AND (emse_next_attempt_at IS NULL OR emse_next_attempt_at <= NOW())
         ORDER BY emse_priority ASC, emse_created_at ASC
         LIMIT ${options.limit}
           FOR UPDATE SKIP LOCKED
      )
      UPDATE email_sending AS e
         SET emse_status = 'processing',
             emse_lease_until = NOW() + (${options.leaseMs}::double precision * INTERVAL '1 millisecond'),
             emse_attempts = e.emse_attempts + 1
        FROM claimed
       WHERE e.emse_id = claimed.emse_id
         AND e.emse_status = 'pending'
      RETURNING e.emse_id, e.emse_login_id, e.emse_from, e.emse_to,
                e.emse_subject, e.emse_body, e.emse_status, e.emse_created_at,
                e.emse_sent_at, e.emse_kind, e.emse_priority, e.emse_text,
                e.emse_provider_ref, e.emse_attempts, e.emse_next_attempt_at,
                e.emse_lease_until, e.emse_delivery
    `.execute(db);

    return result.rows.map((row) => this.mapRow(row));
  }

  /**
   * Cierra un lote de filas como enviadas y anota la referencia del proveedor.
   * El lease se libera: la fila ya no está reservada.
   */
  async markSentBatch(
    ids: string[],
    providerRef?: string,
    trx?: Transaction,
  ): Promise<void> {
    if (ids.length === 0) return;
    const db = this.resolve(trx);
    await sql`
      UPDATE email_sending
         SET emse_status = 'sent',
             emse_sent_at = NOW(),
             emse_lease_until = NULL,
             emse_provider_ref = COALESCE(${providerRef ?? null}::text, emse_provider_ref)
       WHERE emse_id = ANY(${ids}::uuid[])
    `.execute(db);
  }

  /** Cierra un lote de filas como fallidas y libera el lease. */
  async markFailedBatch(ids: string[], trx?: Transaction): Promise<void> {
    if (ids.length === 0) return;
    const db = this.resolve(trx);
    await sql`
      UPDATE email_sending
         SET emse_status = 'failed',
             emse_lease_until = NULL
       WHERE emse_id = ANY(${ids}::uuid[])
    `.execute(db);
  }

  /**
   * Devuelve a `pending` las filas en `processing` cuyo lease venció: el
   * worker que las tenía se murió y otra persona tiene que poder mandarlas.
   * `emse_next_attempt_at` NO se toca: el backoff de la fila sigue valiendo.
   */
  async releaseExpiredLeases(trx?: Transaction): Promise<number> {
    const db = this.resolve(trx);
    const result = await sql<{ emse_id: string }>`
      UPDATE email_sending
         SET emse_status = 'pending',
             emse_lease_until = NULL
       WHERE emse_status = 'processing'
         AND emse_lease_until IS NOT NULL
         AND emse_lease_until <= NOW()
      RETURNING emse_id
    `.execute(db);

    return result.rows.length;
  }

  private resolve(trx?: Transaction): Database {
    // SAFETY: Transaction is an opaque domain token; only Kysely transaction
    // objects are ever passed from the transaction manager.
    return (trx as Database | undefined) ?? this.db;
  }

  private mapRow(row: EmailSendingRow): EmailSending {
    return {
      id: row.emse_id,
      loginId: row.emse_login_id,
      from: row.emse_from,
      to: row.emse_to,
      subject: row.emse_subject,
      body: row.emse_body,
      status: row.emse_status,
      createdAt: row.emse_created_at,
      sentAt: row.emse_sent_at ?? undefined,
      kind: row.emse_kind,
      priority: row.emse_priority,
      text: row.emse_text ?? undefined,
      providerRef: row.emse_provider_ref ?? undefined,
      attempts: row.emse_attempts,
      nextAttemptAt: row.emse_next_attempt_at ?? undefined,
      leaseUntil: row.emse_lease_until ?? undefined,
      delivery: row.emse_delivery ?? undefined,
    };
  }
}
