import type { Clock } from "../../domain/ports/clock";
import type { EmailMessage } from "../../domain/ports/email-sender";
import type {
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
  EmailSendingRetry,
} from "../../domain/ports/email-sending-repository";
import { EmailSendError } from "./email-send-error";

/**
 * Resultado del ciclo de drenaje para tests y métricas.
 */
export interface DrainResult {
  /** Filas reclamadas en esta corrida. */
  processed: number;
  sent: number;
  failed: number;
  /** Mensajes re-programados para otro intento (error retryable). */
  pending: number;
}

/**
 * El sender que el drenador necesita. Es el `EmailSender` del dominio, con
 * una diferencia: el envío puede devolver la referencia que dio el
 * proveedor (el `MessageId` de SES) para anotarla en la fila.
 *
 * El `EmailSender` del puerto sigue sirviendo (su `send` devuelve `void`),
 * así que un adapter sin referencia sigue siendo válido acá.
 */
export interface DrainEmailSender {
  send(message: EmailMessage): Promise<void | { providerRef?: string }>;
}

export interface DrainEmailSendingDeps {
  repository: EmailSendingRepository;
  sender: DrainEmailSender;
  /** Reloj inyectado (tests). Por defecto, el reloj del sistema. */
  clock?: Clock;
  /** Logger opcional (para tests). Solo recibe ids, nunca to/subject/body. */
  logger?: {
    warn: (message: string, context?: Record<string, unknown>) => void;
    error: (message: string, context?: Record<string, unknown>) => void;
  };
  /** Tope de mensajes por corrida (presupuesto de filas). */
  limit?: number;
  /** Cuántas filas se reclaman por vuelta. */
  chunkSize?: number;
  /** Durante cuántos milisegundos la fila queda reservada por el worker. */
  leaseMs?: number;
  /** Cuántos envíos corren al mismo tiempo. */
  concurrency?: number;
  /** Cuántos intentos tiene una fila antes de darla por fallida. */
  maxAttempts?: number;
  /** Base del backoff exponencial entre reintentos. */
  backoffBaseMs?: number;
  /** Tope del backoff exponencial. */
  backoffMaxMs?: number;
  /** Presupuesto de tiempo de la corrida (milisegundos). */
  maxDurationMs?: number;
}

const DEFAULT_LIMIT = 100;
const DEFAULT_CHUNK_SIZE = 20;
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_CONCURRENCY = 5;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BACKOFF_BASE_MS = 30_000;
const DEFAULT_BACKOFF_MAX_MS = 15 * 60_000;
const DEFAULT_MAX_DURATION_MS = 30_000;

const systemClock: Clock = { now: () => new Date() };

/**
 * El resultado de enviar UNA fila.
 */
type SendOutcome =
  | { id: string; ok: true; providerRef?: string }
  | { id: string; ok: false; retryable: boolean; errorName: string };

/**
 * Drena la cola de emails reserving los lotes con `claimBatch` (S3).
 *
 * La corrida:
 * 1. libera los leases vencidos (la recuperación: el worker anterior se
 *    murió y dejó filas reservadas);
 * 2. reclama un lote con un lease, manda sus filas con CONCURRENCIA ACOTADA,
 *    y cierra el lote por lotes (`markSentBatch` / `markFailedBatch`);
 * 3. un error RETRYABLE no falla la fila: programa el siguiente intento con
 *    backoff exponencial (`emse_next_attempt_at`), y solo la da por fallida
 *    cuando se agotan los intentos;
 * 4. repite hasta que no queda nada reclamable, o hasta que se agota el
 *    presupuesto de filas o el de tiempo (una cola enorme no puede dejar
 *    filas reservadas que el worker no alcanza a mandar).
 *
 * Importante: en ningún caso se loguean `to`, `subject` ni `body` (PRD §9).
 * Solo se loguean el id del mensaje y la clasificación del error.
 */
export async function drainEmailSending(
  deps: DrainEmailSendingDeps,
): Promise<DrainResult> {
  const clock = deps.clock ?? systemClock;
  const logger = deps.logger ?? console;
  const limit = Math.max(0, deps.limit ?? DEFAULT_LIMIT);
  const chunkSize = Math.max(1, deps.chunkSize ?? DEFAULT_CHUNK_SIZE);
  const leaseMs = Math.max(1, deps.leaseMs ?? DEFAULT_LEASE_MS);
  const concurrency = Math.max(1, deps.concurrency ?? DEFAULT_CONCURRENCY);
  const maxAttempts = Math.max(1, deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const backoffBaseMs = Math.max(1, deps.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS);
  const backoffMaxMs = Math.max(
    backoffBaseMs,
    deps.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS,
  );
  const maxDurationMs = Math.max(0, deps.maxDurationMs ?? DEFAULT_MAX_DURATION_MS);

  const deadline = clock.now().getTime() + maxDurationMs;

  let processed = 0;
  let sent = 0;
  let failed = 0;
  let pending = 0;

  // Recuperación: las filas en `processing` cuyo lease venció vuelven a la
  // cola. Sin esto, el worker que se murió dejaría filas reservadas para
  // siempre.
  const released = await deps.repository.releaseExpiredLeases();
  if (released > 0) {
    logger.warn("[email-sending] released expired leases", { released });
  }

  while (processed < limit && clock.now().getTime() < deadline) {
    const claimed = await deps.repository.claimBatch({
      limit: Math.min(chunkSize, limit - processed),
      leaseMs,
    });
    if (claimed.length === 0) break;

    const outcomes = await sendChunk(claimed, concurrency, deps.sender);

    // Un solo reloj para el lote: el backoff de las filas del lote se
    // calcula contra el mismo instante.
    const now = clock.now().getTime();
    const claimedById = new Map(claimed.map((row) => [row.id, row]));
    const sentRows: EmailSendingClose[] = [];
    const failedRows: EmailSendingClose[] = [];
    const retryRows: EmailSendingRetry[] = [];

    for (const outcome of outcomes) {
      const message = claimedById.get(outcome.id);
      // El lease es el token de propiedad de la fila: sin él, el cierre se
      // rechaza. Un reclamo siempre lo trae.
      const leaseUntil = message?.leaseUntil;
      if (!leaseUntil) {
        failed += 1;
        logger.error("[email-sending] claimed row without lease; skipped", {
          id: outcome.id,
        });
        continue;
      }

      if (outcome.ok) {
        sentRows.push({
          id: outcome.id,
          leaseUntil,
          providerRef: outcome.providerRef,
        });
        sent += 1;
        continue;
      }

      if (!outcome.retryable) {
        failedRows.push({ id: outcome.id, leaseUntil });
        failed += 1;
        logger.error("[email-sending] send failed; marked failed", {
          id: outcome.id,
          errorName: outcome.errorName,
        });
        continue;
      }

      // Error retryable: la fila se reprograma mientras le queden intentos.
      // `emse_attempts` sube en el reclamo, así que cuenta el intento actual.
      const attempts = message?.attempts ?? 1;
      if (attempts >= maxAttempts) {
        failedRows.push({ id: outcome.id, leaseUntil });
        failed += 1;
        logger.error("[email-sending] send failed; attempts exhausted", {
          id: outcome.id,
          errorName: outcome.errorName,
          attempts,
        });
        continue;
      }

      const nextAttemptAt = new Date(
        now + backoffMs(attempts, backoffBaseMs, backoffMaxMs),
      );
      retryRows.push({ id: outcome.id, leaseUntil, nextAttemptAt });
      pending += 1;
      logger.warn("[email-sending] retryable send error; retry scheduled", {
        id: outcome.id,
        errorName: outcome.errorName,
        attempts,
      });
    }

    // Cierre POR LOTE: una sentencia por grupo, no una por fila.
    if (sentRows.length > 0) {
      await deps.repository.markSentBatch(sentRows);
    }
    if (failedRows.length > 0) {
      await deps.repository.markFailedBatch(failedRows);
    }
    if (retryRows.length > 0) {
      await deps.repository.scheduleRetryBatch(retryRows);
    }

    processed += claimed.length;
  }

  return { processed, sent, failed, pending };
}

/**
 * Manda las filas del lote con, como máximo, `concurrency` envíos al mismo
 * tiempo. El orden de los resultados es el del lote.
 */
async function sendChunk(
  messages: EmailSending[],
  concurrency: number,
  sender: DrainEmailSender,
): Promise<SendOutcome[]> {
  const outcomes = new Array<SendOutcome>(messages.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= messages.length) return;
      outcomes[index] = await sendOne(messages[index]!, sender);
    }
  };

  const workers = Math.min(concurrency, messages.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  return outcomes;
}

/**
 * Envía UNA fila y clasifica el resultado. Un error que no es
 * `EmailSendError` se trata como NO retryable (política conservadora: antes
 * se marcaba failed y no se reintentaba nunca).
 */
async function sendOne(
  message: EmailSending,
  sender: DrainEmailSender,
): Promise<SendOutcome> {
  try {
    const outcome = await sender.send({
      from: message.from,
      to: message.to,
      subject: message.subject,
      body: message.body,
      // `body` contiene el HTML renderizado por `RequestOtp`; lo enviamos
      // también como `html` para que el adapter SMTP use text/html.
      html: message.body,
    });
    return { id: message.id, ok: true, providerRef: providerRefOf(outcome) };
  } catch (error) {
    return {
      id: message.id,
      ok: false,
      retryable: error instanceof EmailSendError && error.retryable,
      errorName: error instanceof Error ? error.name : typeof error,
    };
  }
}

/**
 * La referencia del proveedor, si el adapter la devolvió.
 */
function providerRefOf(
  outcome: void | { providerRef?: string },
): string | undefined {
  if (typeof outcome === "object" && outcome !== null) {
    return outcome.providerRef;
  }
  return undefined;
}

/**
 * El backoff es exponencial sobre el número de intento: el primer fallo
 * espera `base`, el segundo `2 * base`, el tercero `4 * base`, … (con tope).
 */
function backoffMs(attempts: number, baseMs: number, maxMs: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(baseMs * 2 ** exponent, maxMs);
}
