import type { Transaction } from "./transaction";

/**
 * El estado de una fila dentro de NUESTRA cola.
 *
 * `processing` es el estado NUEVO de una fila reservada por un worker (S3 de
 * `odd/tasks/email-queue-ses.md`, decisión L10). El vocabulario que ya
 * existía (`pending`, `sent`, `failed`) NO se renombra ni se restringe: se
 * suma un valor. Lo que reportó el PROVIDER es otra cosa y vive en
 * `delivery`.
 */
export type EmailSendingStatus = "pending" | "processing" | "sent" | "failed";

/** El kind por defecto de una fila que no dice cuál es. */
export const DEFAULT_EMAIL_KIND = "otp";

/**
 * La prioridad por defecto: más bajo = se reclama antes.
 */
export const DEFAULT_EMAIL_PRIORITY = 100;

/** Las opciones del reclamo de un lote de filas. */
export interface ClaimBatchOptions {
  /** Cuántas filas reclamar, como máximo. */
  limit: number;
  /** Durante cuántos milisegundos la fila queda reservada por el worker. */
  leaseMs: number;
}

export interface EmailSending {
  id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  loginId: string;
  status: EmailSendingStatus;
  createdAt: Date;
  sentAt?: Date;
  /**
   * Qué clase de email es la fila (`otp`, `tasks`, …). La cola no sabe qué
   * significa cada kind: eso vive en la tabla de políticas (S6).
   */
  kind?: string;
  /** La prioridad del reclamo: más bajo, antes. */
  priority?: number;
  /** La alternativa en texto plano de `body`. */
  text?: string;
  /** El id que dio el proveedor al mensaje (el `MessageId` de SES). */
  providerRef?: string;
  /** Cuántas veces se reclamó la fila. */
  attempts?: number;
  /** Cuándo se puede reclamar la fila otra vez (ausente = cuando sea). */
  nextAttemptAt?: Date;
  /** Hasta cuándo la fila está reservada por el worker que la reclamó. */
  leaseUntil?: Date;
  /** Lo que reportó el proveedor (delivered, delayed, bounced, complaint). */
  delivery?: string;
}

/**
 * El API del reclamo: reservar filas en UNA sentencia, cerrarlas por lote y
 * liberar los leases vencidos.
 */
export interface EmailSendingClaimRepository {
  /**
   * Reserva hasta `limit` filas pendientes en UNA sola sentencia y las
   * devuelve. Dos workers nunca reciben la misma fila.
   */
  claimBatch(
    options: ClaimBatchOptions,
    trx?: Transaction,
  ): Promise<EmailSending[]>;
  /** Cierra las filas como enviadas y anota la referencia del proveedor. */
  markSentBatch(
    ids: string[],
    providerRef?: string,
    trx?: Transaction,
  ): Promise<void>;
  /** Cierra las filas como fallidas. */
  markFailedBatch(ids: string[], trx?: Transaction): Promise<void>;
  /**
   * Devuelve a `pending` las filas en `processing` cuyo lease venció (el
   * worker se diedió). Devuelve cuántas devolvió.
   */
  releaseExpiredLeases(trx?: Transaction): Promise<number>;
}

export interface EmailSendingRepository {
  create(message: EmailSending, trx?: Transaction): Promise<void>;
  findPending(limit: number, trx?: Transaction): Promise<EmailSending[]>;
  markSent(id: string, trx?: Transaction): Promise<void>;
  markFailed(id: string, trx?: Transaction): Promise<void>;
  /**
   * El API del reclamo es OPCIONAL en esta unidad: el drain actual (que no
   * cambia hasta la unidad siguiente) y sus dobles de test no lo implementan
   * todavía. Cuando el worker los use, estas cuatro pasan a ser obligatorias
   * (`EmailSendingRepository extends EmailSendingClaimRepository`).
   */
  claimBatch?: EmailSendingClaimRepository["claimBatch"];
  markSentBatch?: EmailSendingClaimRepository["markSentBatch"];
  markFailedBatch?: EmailSendingClaimRepository["markFailedBatch"];
  releaseExpiredLeases?: EmailSendingClaimRepository["releaseExpiredLeases"];
}
