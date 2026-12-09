import type { Transaction } from "./transaction";

/**
 * El estado de una fila dentro de NUESTRA cola.
 *
 * `processing` es el estado de una fila reservada por un worker (S3 de
 * `odd/tasks/email-queue-ses.md`, decisión L10): se suma al vocabulario
 * existente (`pending`, `sent`, `failed`), que no se renombra. Lo que
 * reportó el PROVIDER vive aparte, en `delivery`.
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
 * El cierre de UNA fila de la cola.
 *
 * `leaseUntil` es el TOKEN DE PROPIEDAD: el worker lo recibe en el reclamo y
 * tiene que devolverlo al cerrar. Si el lease venció y otro worker reclamó
 * la fila, el cierre se rechaza: el worker viejo no toca una fila que ya no
 * tiene.
 */
export interface EmailSendingClose {
  id: string;
  /** El lease con el que el worker reclamó la fila. */
  leaseUntil: Date;
  /**
   * La referencia del proveedor de ESTA fila (el `MessageId` de SES): dos
   * correos no comparten referencia.
   */
  providerRef?: string;
}

/**
 * Una fila que se reprograma para otro intento (el backoff).
 */
export interface EmailSendingRetry extends EmailSendingClose {
  /** Cuándo se puede reclamar la fila otra vez. */
  nextAttemptAt: Date;
}

/**
 * Lo que reportó el proveedor sobre UN envío, buscado por su referencia.
 */
export interface EmailDeliveryOutcome {
  /** La referencia del proveedor de la fila (el `MessageId` de SES). */
  providerRef: string;
  /** Lo que reportó: delivered, delayed, undeliverable, complaint, failed. */
  delivery: string;
}

export interface EmailSendingRepository {
  create(message: EmailSending, trx?: Transaction): Promise<void>;
  /**
   * Reserva hasta `limit` filas pendientes en UNA sola sentencia y las
   * devuelve. Dos workers nunca reciben la misma fila (S3).
   */
  claimBatch(
    options: ClaimBatchOptions,
    trx?: Transaction,
  ): Promise<EmailSending[]>;
  /**
   * Cierra las filas como enviadas y anota la referencia del proveedor de
   * cada una. Solo cierra las filas que el worker todavía tiene reservadas.
   */
  markSentBatch(rows: EmailSendingClose[], trx?: Transaction): Promise<void>;
  /**
   * Cierra las filas como fallidas. Solo cierra las filas que el worker
   * todavía tiene reservadas, y nunca pisa una fila que ya está `sent` o
   * `failed`.
   */
  markFailedBatch(rows: EmailSendingClose[], trx?: Transaction): Promise<void>;
  /**
   * Programa el siguiente intento de las filas: vuelven a `pending`, con el
   * lease liberado y `emse_next_attempt_at` en el futuro (el backoff del
   * worker ante un error retryable).
   */
  scheduleRetryBatch(
    rows: EmailSendingRetry[],
    trx?: Transaction,
  ): Promise<void>;
  /**
   * Devuelve a `pending` las filas en `processing` cuyo lease venció (el
   * worker se murió) o que quedaron reservadas sin lease. Devuelve cuántas
   * devolvió.
   */
  releaseExpiredLeases(trx?: Transaction): Promise<number>;
  /**
   * Anota en `emse_delivery` lo que reportó el proveedor, en la fila cuya
   * referencia es `providerRef`. No toca el estado de la cola: una demora del
   * proveedor no devuelve la fila a `pending`.
   *
   * Devuelve si encontró la fila. Si no la encontró, el evento todavía no se
   * puede anotar y el que llama tiene que reintentarlo: la referencia del
   * proveedor puede recién escribirse en la fila.
   *
   * Opcional a propósito: los fakes de la cola no implementan el evento de
   * entrega.
   */
  recordDeliveryOutcome?(
    outcome: EmailDeliveryOutcome,
    trx?: Transaction,
  ): Promise<boolean>;
}
