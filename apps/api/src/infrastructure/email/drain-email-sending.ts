import type { Clock } from "../../domain/ports/clock";
import type { EmailMessage } from "../../domain/ports/email-sender";
import type {
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
} from "../../domain/ports/email-sending-repository";
import { DEFAULT_EMAIL_MAX_ATTEMPTS } from "../../domain/ports/email-sending-repository";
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
 * El `EmailSender` del dominio con una diferencia: el envío puede devolver
 * la referencia del proveedor (el `MessageId` de SES) para anotarla en la
 * fila. El `send` del puerto devuelve `void`, así que un adapter sin
 * referencia sigue siendo válido.
 */
export interface DrainEmailSender {
  send(message: EmailMessage): Promise<void | { providerRef?: string }>;
}

/** El logger del drenador: solo ids y clasificación de errores. */
interface DrainLogger {
  warn: (message: string, context?: Record<string, unknown>) => void;
  error: (message: string, context?: Record<string, unknown>) => void;
}

export interface DrainEmailSendingDeps {
  repository: EmailSendingRepository;
  sender: DrainEmailSender;
  /** Reloj inyectado (tests). Por defecto, el reloj del sistema. */
  clock?: Clock;
  /** Logger opcional (para tests). Solo recibe ids, nunca to/subject/body. */
  logger?: DrainLogger;
  /** Tope de mensajes por corrida (presupuesto de filas). */
  limit?: number;
  /** Cuántas filas se reclaman por vuelta. */
  chunkSize?: number;
  /** Durante cuántos milisegundos la fila queda reservada por el worker. */
  leaseMs?: number;
  /** Cuántos envíos corren al mismo tiempo. */
  concurrency?: number;
  /**
   * Tope de intentos de una fila que NO trae presupuesto propio (el tope
   * global). La fila con presupuesto usa el suyo.
   */
  maxAttempts?: number;
  /** Base del backoff exponencial entre reintentos. */
  backoffBaseMs?: number;
  /** Tope del backoff exponencial. */
  backoffMaxMs?: number;
  /** Presupuesto de tiempo de la corrida (milisegundos). */
  maxDurationMs?: number;
}

const DEFAULT_LIMIT = 100;
// El lease tiene que aguantar el peor caso de un lote entero: olas × lo que
// tarda el adapter en agotar sus timeouts. Con 10 filas y concurrencia 5 son
// 2 olas de 15 s, y 120 s de lease dejan un margen de 4×.
export const DEFAULT_CHUNK_SIZE = 10;
export const DEFAULT_LEASE_MS = 120_000;
export const DEFAULT_CONCURRENCY = 5;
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

/** La política de reintentos de una fila. */
interface RetryPolicy {
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
}

/** Lo que hace falta para cerrar una fila. */
interface CloseContext {
  repository: EmailSendingRepository;
  clock: Clock;
  logger: DrainLogger;
  policy: RetryPolicy;
  counts: { sent: number; failed: number; pending: number };
}

/**
 * Drena la cola de emails reserving los lotes con `claimBatch` (S3).
 *
 * Antes de la vuelta libera los leases vencidos (recuperación). Después
 * reclama un lote con lease y manda sus filas con concurrencia acotada.
 * Cada fila se cierra en cuanto termina SU envío: la referencia del
 * proveedor queda escrita sin esperar a las filas lentas del lote, y
 * ninguna fila espera a una hermana más lenta.
 *
 * Un error retryable programa el siguiente intento con backoff exponencial
 * (`emse_next_attempt_at`); la fila solo se da por fallida cuando se agotan
 * los intentos. Se repite hasta que no queda nada reclamable o hasta que se
 * agota el presupuesto de filas o de tiempo, para no dejar filas reservadas
 * que el worker no alcanza a mandar.
 *
 * La entrega es at-least-once: una caída entre que el proveedor acepta el
 * mensaje y la fila queda cerrada devuelve la fila a la cola y la reenvía.
 *
 * En ningún caso se loguean `to`, `subject` ni `body` (PRD §9): solo el id
 * del mensaje y la clasificación del error.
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
  const maxAttempts = Math.max(
    1,
    deps.maxAttempts ?? DEFAULT_EMAIL_MAX_ATTEMPTS,
  );
  const backoffBaseMs = Math.max(1, deps.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS);
  const backoffMaxMs = Math.max(
    backoffBaseMs,
    deps.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS,
  );
  const maxDurationMs = Math.max(0, deps.maxDurationMs ?? DEFAULT_MAX_DURATION_MS);

  const deadline = clock.now().getTime() + maxDurationMs;

  let processed = 0;
  const counts = { sent: 0, failed: 0, pending: 0 };

  // Recuperación: las filas cuyo lease venció vuelven a la cola.
  const released = await deps.repository.releaseExpiredLeases();
  if (released > 0) {
    logger.warn("[email-sending] released expired leases", { released });
  }

  const context: CloseContext = {
    repository: deps.repository,
    clock,
    logger,
    policy: { maxAttempts, backoffBaseMs, backoffMaxMs },
    counts,
  };

  while (processed < limit && clock.now().getTime() < deadline) {
    const claimed = await deps.repository.claimBatch({
      limit: Math.min(chunkSize, limit - processed),
      leaseMs,
    });
    if (claimed.length === 0) break;

    await sendChunk(claimed, concurrency, deps.sender, context);

    processed += claimed.length;
  }

  return {
    processed,
    sent: counts.sent,
    failed: counts.failed,
    pending: counts.pending,
  };
}

/**
 * Manda las filas del lote con, como máximo, `concurrency` envíos al mismo
 * tiempo.
 */
async function sendChunk(
  messages: EmailSending[],
  concurrency: number,
  sender: DrainEmailSender,
  context: CloseContext,
): Promise<void> {
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= messages.length) return;
      const message = messages[index]!;
      const outcome = await sendOne(message, sender);
      await closeRow(message, outcome, context);
    }
  };

  const workers = Math.min(concurrency, messages.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
}

/**
 * Cierra UNA fila en cuanto termina su envío.
 *
 * El cierre lleva el lease del reclamo: ese lease es el token de propiedad,
 * así que la fila solo se cierra si el worker todavía la tiene. Cerrar por
 * fila (y no por lote) deja la referencia del proveedor escrita al terminar
 * el envío, sin esperar a las filas lentas del lote.
 */
async function closeRow(
  message: EmailSending,
  outcome: SendOutcome,
  context: CloseContext,
): Promise<void> {
  const leaseUntil = message.leaseUntil;
  if (!leaseUntil) {
    context.counts.failed += 1;
    context.logger.error("[email-sending] claimed row without lease; skipped", {
      id: outcome.id,
    });
    return;
  }

  const close: EmailSendingClose = { id: outcome.id, leaseUntil };

  if (outcome.ok) {
    await context.repository.markSentBatch([
      { ...close, providerRef: outcome.providerRef },
    ]);
    context.counts.sent += 1;
    return;
  }

  if (!outcome.retryable) {
    await context.repository.markFailedBatch([close]);
    context.counts.failed += 1;
    context.logger.error("[email-sending] send failed; marked failed", {
      id: outcome.id,
      errorName: outcome.errorName,
    });
    return;
  }

  // Error retryable: la fila se reprograma mientras le queden intentos
  // (`emse_attempts` sube en el reclamo, así que cuenta el actual).
  //
  // El presupuesto es el de la FILA: el worker lee un número y no sabe qué
  // kind es (S6). Sin presupuesto propio, vale el tope global.
  const attempts = message.attempts ?? 1;
  const budget = message.maxAttempts ?? context.policy.maxAttempts;
  if (attempts >= budget) {
    await context.repository.markFailedBatch([close]);
    context.counts.failed += 1;
    context.logger.error("[email-sending] send failed; attempts exhausted", {
      id: outcome.id,
      errorName: outcome.errorName,
      attempts,
      budget,
    });
    return;
  }

  const nextAttemptAt = new Date(
    context.clock.now().getTime() +
      backoffMs(
        attempts,
        context.policy.backoffBaseMs,
        context.policy.backoffMaxMs,
      ),
  );
  await context.repository.scheduleRetryBatch([{ ...close, nextAttemptAt }]);
  context.counts.pending += 1;
  context.logger.warn("[email-sending] retryable send error; retry scheduled", {
    id: outcome.id,
    errorName: outcome.errorName,
    attempts,
  });
}

/**
 * Envía UNA fila y clasifica el resultado. Un error que no es `EmailSendError`
 * se trata como NO retryable (política conservadora).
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
      // La alternativa en texto plano viaja con la fila: sin ella, el
      // cliente que no entiende HTML recibe el HTML crudo.
      ...(message.text ? { text: message.text } : {}),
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
 * Backoff exponencial sobre el número de intento: `base`, `2 * base`,
 * `4 * base`, … (con tope).
 */
function backoffMs(attempts: number, baseMs: number, maxMs: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(baseMs * 2 ** exponent, maxMs);
}
