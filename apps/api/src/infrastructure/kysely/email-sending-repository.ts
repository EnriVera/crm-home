import { sql } from "kysely";
import type {
  ClaimBatchOptions,
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
  EmailSendingRetry,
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
    // `processing` es un estado que SOLO alcanza un reclamo: una fila creada
    // así quedaría reservada sin lease, y `releaseExpiredLeases` no la
    // encontraría (su lease es NULL) → la fila quedaría trabada para
    // siempre. La cola se crea siempre en `pending`.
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
        // Omitting them keeps today's behaviour: an OTP with the default
        // priority and without a plain-text alternative.
        emse_kind: message.kind ?? DEFAULT_EMAIL_KIND,
        emse_priority: message.priority ?? DEFAULT_EMAIL_PRIORITY,
        emse_text: message.text ?? null,
      })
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
   *
   * El lease se mide con `clock_timestamp()` (el reloj de pared), NO con
   * `NOW()` (el inicio de la transacción): un reclamo dentro de una
   * transacción que vive más que el lease no puede comprometer un lease que
   * ya venció. Además se trunca a milisegundos para que el valor que vuelve
   * al worker y el que se guarda en la fila sean EXACTAMENTE el mismo (el
   * token de propiedad del cierre).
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
                e.emse_lease_until, e.emse_delivery
    `.execute(db);

    return result.rows.map((row) => this.mapRow(row));
  }

  /**
   * Cierra un lote de filas como enviadas y anota la referencia del proveedor
   * DE CADA una (dos correos no comparten `MessageId`).
   *
   * El cierre es CONDICIONAL: solo cierra las filas que el worker todavía
   * tiene reservadas (`emse_status = 'processing'` y el MISMO lease con el
   * que las reclamó). Un worker que perdió la fila (se le venció el lease y
   * otro worker la reclamó) NO puede cerrarla, y una fila ya `sent` o
   * `failed` no se pisa. El lease se libera: la fila ya no está reservada.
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
   * Cierra un lote de filas como fallidas y libera el lease. Con la misma
   * guarda de propiedad que `markSentBatch`: ni pisa una fila que ya está
   * `sent` o `failed`, ni una fila que otro worker tiene reservada.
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
   * con el lease liberado y `emse_next_attempt_at` en el futuro. Es el
   * backoff del worker ante un error retryable.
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
   * `emse_next_attempt_at` NO se toca: el backoff de la fila sigue valiendo.
   *
   * También libera las filas en `processing` SIN lease (NULL): son filas que
   * quedaron reservadas a medias y, sin este caso, nunca volverían a la
   * cola. La expiración se mide con `clock_timestamp()` (reloj de pared),
   * igual que el lease.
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
