import { sql } from "kysely";
import type {
  ClaimBatchOptions,
  EmailDeliveryOutcome,
  EmailQueueMaintenanceRepository,
  EmailQueuePurge,
  EmailQueueRetention,
  EmailQueueStats,
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
  EmailSendingRetry,
  EmailSendingStatus,
} from "../../domain/ports/email-sending-repository";
import {
  DEFAULT_EMAIL_KIND,
  DEFAULT_EMAIL_MAX_ATTEMPTS,
  DEFAULT_EMAIL_PRIORITY,
} from "../../domain/ports/email-sending-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type { Database } from "./database";

/**
 * La fila de `email_sending` como la devuelve Postgres.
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
  emse_max_attempts: number;
  emse_next_attempt_at: Date | null;
  emse_lease_until: Date | null;
  emse_delivery: string | null;
}

export class KyselyEmailSendingRepository
  implements EmailSendingRepository, EmailQueueMaintenanceRepository
{
  constructor(private readonly db: Database) {}

  async create(message: EmailSending, trx?: Transaction): Promise<void> {
    // `processing` solo lo alcanza un reclamo: creada así, la fila quedaría
    // reservada sin lease y `releaseExpiredLeases` no la encontraría.
    if (message.status === "processing") {
      throw new Error(
        "create() no acepta status 'processing': ese estado solo lo alcanza un reclamo (claimBatch).",
      );
    }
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
        // Sin estos campos, la fila sale con la prioridad por defecto y sin
        // alternativa en texto plano.
        emse_kind: message.kind ?? DEFAULT_EMAIL_KIND,
        emse_priority: message.priority ?? DEFAULT_EMAIL_PRIORITY,
        emse_text: message.text ?? null,
        // El presupuesto de intentos viaja con la fila: el worker lee el
        // número y no sabe qué kind es.
        emse_max_attempts: message.maxAttempts ?? DEFAULT_EMAIL_MAX_ATTEMPTS,
      })
      .execute();
  }

  /**
   * Reserva un lote de filas en UNA sentencia (S3).
   *
   * Es un `UPDATE ... FROM (SELECT ... FOR UPDATE SKIP LOCKED)`: el SELECT
   * elige las filas reclamables y las BLOQUEA con `SKIP LOCKED` (un worker
   * saltea la fila bloqueada en vez de esperar), así dos workers nunca se
   * quedan con la misma fila; el UPDATE las marca `processing` con su lease
   * y sube el contador de intentos. `SKIP LOCKED` exige `READ COMMITTED`, el
   * default de Postgres, así que funciona con el pool de siempre.
   *
   * El lease se mide con `clock_timestamp()` (reloj de pared), NO con
   * `NOW()` (inicio de la transacción): un reclamo dentro de una transacción
   * larga no puede comprometer un lease ya vencido. Se trunca a milisegundos
   * para que el valor que vuelve al worker y el de la fila sean EXACTAMENTE
   * el mismo (el token de propiedad del cierre).
   */
  async claimBatch(
    options: ClaimBatchOptions,
    trx?: Transaction,
  ): Promise<EmailSending[]> {
    const db = this.resolve(trx);
    const result = await sql<EmailSendingRow>`
      WITH lease AS MATERIALIZED (
        SELECT date_trunc(
                 'milliseconds',
                 clock_timestamp() + (${options.leaseMs}::double precision * INTERVAL '1 millisecond')
               ) AS lease_until
      ), claimed AS (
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
             emse_lease_until = lease.lease_until,
             emse_attempts = e.emse_attempts + 1
        FROM claimed, lease
       WHERE e.emse_id = claimed.emse_id
         AND e.emse_status = 'pending'
      RETURNING e.emse_id, e.emse_login_id, e.emse_from, e.emse_to,
                e.emse_subject, e.emse_body, e.emse_status, e.emse_created_at,
                e.emse_sent_at, e.emse_kind, e.emse_priority, e.emse_text,
                e.emse_provider_ref, e.emse_attempts, e.emse_next_attempt_at,
                e.emse_lease_until, e.emse_delivery, e.emse_max_attempts
    `.execute(db);

    return result.rows.map((row) => this.mapRow(row));
  }

  /**
   * Cierra un lote de filas como enviadas y anota la referencia del proveedor
   * DE CADA una (dos correos no comparten `MessageId`).
   *
   * El cierre es CONDICIONAL: solo cierra las filas que el worker todavía
   * tiene reservadas (`processing` con SU lease). Un worker que perdió la
   * fila NO puede cerrarla, y una fila ya `sent` o `failed` no se pisa.
   */
  async markSentBatch(
    rows: EmailSendingClose[],
    trx?: Transaction,
  ): Promise<void> {
    if (rows.length === 0) return;
    const db = this.resolve(trx);
    const payload = JSON.stringify(
      rows.map((row) => ({
        id: row.id,
        lease_until: row.leaseUntil.toISOString(),
        provider_ref: row.providerRef ?? null,
      })),
    );
    await sql`
      UPDATE email_sending AS e
         SET emse_status = 'sent',
             emse_sent_at = NOW(),
             emse_lease_until = NULL,
             emse_provider_ref = COALESCE(v.provider_ref, e.emse_provider_ref)
        FROM jsonb_to_recordset(${payload}::jsonb)
              AS v(id uuid, lease_until timestamptz, provider_ref text)
       WHERE e.emse_id = v.id
         AND e.emse_status = 'processing'
         AND e.emse_lease_until = v.lease_until
    `.execute(db);
  }

  /**
   * Cierra un lote de filas como fallidas y libera el lease, con la misma
   * guarda de propiedad que `markSentBatch`.
   */
  async markFailedBatch(
    rows: EmailSendingClose[],
    trx?: Transaction,
  ): Promise<void> {
    if (rows.length === 0) return;
    const db = this.resolve(trx);
    const payload = JSON.stringify(
      rows.map((row) => ({
        id: row.id,
        lease_until: row.leaseUntil.toISOString(),
      })),
    );
    await sql`
      UPDATE email_sending AS e
         SET emse_status = 'failed',
             emse_lease_until = NULL
        FROM jsonb_to_recordset(${payload}::jsonb)
              AS v(id uuid, lease_until timestamptz)
       WHERE e.emse_id = v.id
         AND e.emse_status = 'processing'
         AND e.emse_lease_until = v.lease_until
    `.execute(db);
  }

  /**
   * Programa el siguiente intento de un lote de filas: vuelven a `pending`,
   * con el lease liberado y `emse_next_attempt_at` en el futuro (el backoff).
   *
   * `emse_attempts` NO se toca: el contador lo sube el reclamo, así que un
   * worker que se muere también cuenta su intento.
   */
  async scheduleRetryBatch(
    rows: EmailSendingRetry[],
    trx?: Transaction,
  ): Promise<void> {
    if (rows.length === 0) return;
    const db = this.resolve(trx);
    const payload = JSON.stringify(
      rows.map((row) => ({
        id: row.id,
        lease_until: row.leaseUntil.toISOString(),
        next_attempt_at: row.nextAttemptAt.toISOString(),
      })),
    );
    await sql`
      UPDATE email_sending AS e
         SET emse_status = 'pending',
             emse_next_attempt_at = v.next_attempt_at,
             emse_lease_until = NULL
        FROM jsonb_to_recordset(${payload}::jsonb)
              AS v(id uuid, lease_until timestamptz, next_attempt_at timestamptz)
       WHERE e.emse_id = v.id
         AND e.emse_status = 'processing'
         AND e.emse_lease_until = v.lease_until
    `.execute(db);
  }

  /**
   * Devuelve a `pending` las filas en `processing` cuyo lease venció: el
   * worker que las tenía se murió y otra persona tiene que poder mandarlas.
   *
   * También libera las filas en `processing` SIN lease (NULL): si no,
   * nunca volverían a la cola. La expiración se mide con
   * `clock_timestamp()` (reloj de pared), igual que el lease.
   *
   * `emse_next_attempt_at` NO se toca: el backoff de la fila sigue valiendo.
   */
  async releaseExpiredLeases(trx?: Transaction): Promise<number> {
    const db = this.resolve(trx);
    const result = await sql<{ emse_id: string }>`
      UPDATE email_sending
         SET emse_status = 'pending',
             emse_lease_until = NULL
       WHERE emse_status = 'processing'
         AND (emse_lease_until IS NULL OR emse_lease_until <= clock_timestamp())
      RETURNING emse_id
    `.execute(db);

    return result.rows.length;
  }

  /**
   * La pasada de retención (T7).
   *
   * Primero se borran las filas que ya no hacen falta y después se limpia el
   * contenido de las que quedan: una fila borrada no se cuenta como
   * "limpiada".
   *
   * Solo se tocan filas TERMINALES (`sent`, `failed`): una fila `pending`
   * espera su turno y una `processing` la tiene un worker con su lease.
   *
   * La ventana del contenido se mide desde `emse_created_at` (el código no
   * sirve después de sus diez minutos de vida) y la de la fila desde
   * `COALESCE(emse_sent_at, emse_created_at)`: así una fila recién cerrada no
   * se borra en el mismo acto y el evento de entrega la encuentra.
   *
   * El borrado es una sola sentencia: se borran exactamente las filas que esa
   * sentencia seleccionó.
   */
  async purgeExpired(
    retention: EmailQueueRetention,
    trx?: Transaction,
  ): Promise<EmailQueuePurge> {
    const db = this.resolve(trx);
    const contentTtlMs = Math.max(0, retention.contentTtlMs);
    const rowTtlMs = Math.max(0, retention.rowTtlMs);

    const deleted = await sql<{ emse_id: string }>`
      WITH expired AS (
        SELECT emse_id
          FROM email_sending
         WHERE emse_status IN ('sent', 'failed')
           AND COALESCE(emse_sent_at, emse_created_at)
               <= clock_timestamp() - (${rowTtlMs}::double precision * INTERVAL '1 millisecond')
      )
      DELETE FROM email_sending
       WHERE emse_id IN (SELECT emse_id FROM expired)
      RETURNING emse_id
    `.execute(db);

    const cleared = await sql<{ emse_id: string }>`
      UPDATE email_sending
         SET emse_body = '', emse_text = NULL
       WHERE emse_status IN ('sent', 'failed')
         AND emse_created_at
             <= clock_timestamp() - (${contentTtlMs}::double precision * INTERVAL '1 millisecond')
         AND (emse_body <> '' OR emse_text IS NOT NULL)
      RETURNING emse_id
    `.execute(db);

    return { cleared: cleared.rows.length, deleted: deleted.rows.length };
  }

  /**
   * Las cifras de la cola.
   *
   * La edad de la cola es la de la fila reclamable MÁS VIEJA: dice cuánto
   * lleva alguien esperando su código. Una fila en backoff no cuenta: no se
   * puede reclamar todavía.
   */
  async queueStats(trx?: Transaction): Promise<EmailQueueStats> {
    const db = this.resolve(trx);
    const result = await sql<{
      pending: number;
      processing: number;
      failed: number;
      oldest_claimable_age_ms: number;
    }>`
      SELECT
        (COUNT(*) FILTER (WHERE emse_status = 'pending'))::int AS pending,
        (COUNT(*) FILTER (WHERE emse_status = 'processing'))::int AS processing,
        (COUNT(*) FILTER (WHERE emse_status = 'failed'))::int AS failed,
        COALESCE(
          (EXTRACT(EPOCH FROM (
             clock_timestamp() - (MIN(emse_created_at) FILTER (
               WHERE emse_status = 'pending'
                 AND (emse_next_attempt_at IS NULL OR emse_next_attempt_at <= clock_timestamp())
             ))
           )) * 1000)::double precision,
          0
        ) AS oldest_claimable_age_ms
        FROM email_sending
    `.execute(db);

    const row = result.rows[0]!;
    return {
      pending: row.pending,
      processing: row.processing,
      failed: row.failed,
      oldestClaimableAgeMs: Math.round(row.oldest_claimable_age_ms),
    };
  }

  /**
   * Anota lo que reportó el proveedor en la fila cuya referencia es
   * `providerRef`. Solo escribe `emse_delivery`: el estado de la cola no se
   * toca, así que una demora del proveedor no manda la fila a `pending`.
   *
   * Devuelve si encontró la fila. Una referencia que no existe no actualiza
   * nada y no es un error: el evento puede haber llegado antes de que la fila
   * tuviera la referencia del proveedor, y hay que reintentarlo.
   */
  async recordDeliveryOutcome(
    outcome: EmailDeliveryOutcome,
    trx?: Transaction,
  ): Promise<boolean> {
    const db = this.resolve(trx);
    const result = await sql<{ emse_id: string }>`
      UPDATE email_sending
         SET emse_delivery = ${outcome.delivery}
       WHERE emse_provider_ref = ${outcome.providerRef}
      RETURNING emse_id
    `.execute(db);

    return result.rows.length > 0;
  }

  private resolve(trx?: Transaction): Database {
    // `Transaction` es un token opaco del dominio: solo se le pasan objetos
    // de transacción de Kysely.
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
      maxAttempts: row.emse_max_attempts,
      nextAttemptAt: row.emse_next_attempt_at ?? undefined,
      leaseUntil: row.emse_lease_until ?? undefined,
      delivery: row.emse_delivery ?? undefined,
    };
  }
}
