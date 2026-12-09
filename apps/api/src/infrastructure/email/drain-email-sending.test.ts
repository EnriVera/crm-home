import { beforeEach, describe, expect, test } from "bun:test";
import type { Clock } from "../../domain/ports/clock";
import type { EmailMessage } from "../../domain/ports/email-sender";
import type {
  ClaimBatchOptions,
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
  EmailSendingRetry,
} from "../../domain/ports/email-sending-repository";
import { EmailSendError } from "./email-send-error";
import { drainEmailSending } from "./drain-email-sending";

/**
 * Tests unitarios del drenador. Usa fakes de repositorio, sender y clock; no
 * toca SMTP real ni base de datos.
 *
 * Lo que se prueba acá (S1, S3 y S7 de `odd/tasks/email-queue-ses.md`):
 * - el drenador RECLAMA un lote (en vez de leer pendientes sin reservar),
 * - manda el lote con CONCURRENCIA ACOTADA,
 * - cierra los resultados POR LOTE (`markSentBatch` / `markFailedBatch`),
 * - el cierre lleva el LEASE con el que el worker reclamó la fila (el token
 *   de propiedad: sin él, la base rechaza el cierre),
 * - un error retryable PROGRAMA el siguiente intento con backoff exponencial
 *   (en vez de dejar la fila en un limbo),
 * - un error no retryable falla la fila,
 * - el tope de intentos termina los reintentos,
 * - los leases vencidos se liberan (recuperación),
 * - ningún log lleva `to`, `subject` ni `body` (PRD §9).
 */

const LEASE = new Date("2026-01-01T00:01:00.000Z");

function makeMessage(overrides: Partial<EmailSending> = {}): EmailSending {
  return {
    id: "msg-1",
    from: "auth@crmhome.app",
    to: "user@example.com",
    subject: "Tu código de acceso",
    body: "<p>Hola</p>",
    loginId: "login-1",
    status: "pending",
    createdAt: new Date(),
    ...overrides,
  };
}

interface FakeRepo extends EmailSendingRepository {
  readonly claimCalls: ClaimBatchOptions[];
  readonly sentBatches: EmailSendingClose[][];
  readonly failedBatches: EmailSendingClose[][];
  readonly retryBatches: EmailSendingRetry[][];
  readonly releaseCalls: number;
}

/**
 * Repositorio en memoria: simula la cola (reclamar, cerrar por lote,
 * programar el reintento, liberar leases vencidos).
 */
function makeFakeRepo(rows: EmailSending[]): FakeRepo {
  const state = {
    pending: rows.map((row) => ({ ...row })),
    claimCalls: [] as ClaimBatchOptions[],
    sentBatches: [] as EmailSendingClose[][],
    failedBatches: [] as EmailSendingClose[][],
    retryBatches: [] as EmailSendingRetry[][],
    releaseCalls: 0,
  };

  return {
    get claimCalls() {
      return state.claimCalls;
    },
    get sentBatches() {
      return state.sentBatches;
    },
    get failedBatches() {
      return state.failedBatches;
    },
    get retryBatches() {
      return state.retryBatches;
    },
    get releaseCalls() {
      return state.releaseCalls;
    },
    async create() {
      throw new Error("no usado en este test");
    },
    async claimBatch(options: ClaimBatchOptions): Promise<EmailSending[]> {
      state.claimCalls.push(options);
      const taken = state.pending.slice(0, options.limit);
      state.pending = state.pending.slice(options.limit);
      // Como el repository real: el reclamo sube el contador de intentos y
      // reserva la fila con un lease.
      return taken.map((row) => ({
        ...row,
        status: "processing",
        attempts: (row.attempts ?? 0) + 1,
        leaseUntil: LEASE,
      }));
    },
    async markSentBatch(rows: EmailSendingClose[]): Promise<void> {
      state.sentBatches.push([...rows]);
    },
    async markFailedBatch(rows: EmailSendingClose[]): Promise<void> {
      state.failedBatches.push([...rows]);
    },
    async scheduleRetryBatch(rows: EmailSendingRetry[]): Promise<void> {
      state.retryBatches.push([...rows]);
    },
    async releaseExpiredLeases(): Promise<number> {
      state.releaseCalls += 1;
      return 0;
    },
  };
}

interface FakeSender {
  send(message: EmailMessage): Promise<void | { providerRef?: string }>;
  readonly sent: EmailMessage[];
  /** Máximo de envíos en vuelo al mismo tiempo. */
  readonly maxInFlight: number;
}

/**
 * Sender en memoria. `behavior` decide si el envío falla y con qué error;
 * `providerRef` simula la referencia que devuelve el proveedor (SES).
 */
function makeFakeSender(
  behavior: (message: EmailMessage) => Promise<void> = async () => {},
  providerRef?: string,
): FakeSender {
  const state = {
    sent: [] as EmailMessage[],
    inFlight: 0,
    maxInFlight: 0,
  };

  return {
    get sent() {
      return state.sent;
    },
    get maxInFlight() {
      return state.maxInFlight;
    },
    async send(message: EmailMessage) {
      state.inFlight += 1;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
      try {
        await behavior(message);
        state.sent.push(message);
        return providerRef ? { providerRef } : undefined;
      } finally {
        state.inFlight -= 1;
      }
    },
  };
}

/** Reloj controlable: `stepMs` hace avanzar el tiempo en cada lectura. */
class FakeClock implements Clock {
  private current: Date;

  constructor(
    start: Date = new Date("2026-01-01T00:00:00.000Z"),
    private readonly stepMs = 0,
  ) {
    this.current = new Date(start);
  }

  now(): Date {
    const value = new Date(this.current);
    this.current = new Date(this.current.getTime() + this.stepMs);
    return value;
  }
}

describe("drainEmailSending", () => {
  let logs: Array<{ level: "warn" | "error"; msg: string; ctx?: unknown }>;

  beforeEach(() => {
    logs = [];
  });

  function logger() {
    return {
      warn: (msg: string, ctx?: Record<string, unknown>) => {
        logs.push({ level: "warn", msg, ctx });
      },
      error: (msg: string, ctx?: Record<string, unknown>) => {
        logs.push({ level: "error", msg, ctx });
      },
    };
  }

  test("reclama un lote con lease y lo manda con html = body", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1", body: "<p>x</p>" })]);
    const sender = makeFakeSender();

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(repo.claimCalls).toHaveLength(2);
    expect(repo.claimCalls[0]?.limit).toBe(20);
    expect(repo.claimCalls[0]?.leaseMs).toBe(60_000);
    expect(sender.sent[0]).toEqual({
      from: "auth@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "<p>x</p>",
      html: "<p>x</p>",
    });
  });

  test("cierra TODO el lote con una sola llamada a markSentBatch", async () => {
    const repo = makeFakeRepo([
      makeMessage({ id: "m1" }),
      makeMessage({ id: "m2" }),
      makeMessage({ id: "m3" }),
    ]);
    const sender = makeFakeSender();

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(result).toEqual({ processed: 3, sent: 3, failed: 0, pending: 0 });
    expect(repo.sentBatches).toHaveLength(1);
    expect(repo.sentBatches[0]?.map((row) => row.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);
    expect(repo.failedBatches).toEqual([]);
  });

  test("el cierre lleva el lease con el que el worker reclamó la fila", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1" })]);
    const sender = makeFakeSender();

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    // El lease es el token de propiedad: sin él la base rechaza el cierre.
    expect(repo.sentBatches[0]?.[0]?.leaseUntil).toEqual(LEASE);
  });

  test("acota la concurrencia al valor inyectado", async () => {
    const rows = Array.from({ length: 6 }, (_, index) =>
      makeMessage({ id: `m${index}` }),
    );
    const repo = makeFakeRepo(rows);
    const sender = makeFakeSender(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      chunkSize: 6,
      concurrency: 2,
    });

    expect(sender.maxInFlight).toBe(2);
    expect(sender.sent).toHaveLength(6);
  });

  test("la concurrencia por defecto es 5", async () => {
    const rows = Array.from({ length: 12 }, (_, index) =>
      makeMessage({ id: `m${index}` }),
    );
    const repo = makeFakeRepo(rows);
    const sender = makeFakeSender(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      chunkSize: 12,
    });

    expect(sender.maxInFlight).toBe(5);
  });

  test("un error retryable programa el siguiente intento con backoff", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const repo = makeFakeRepo([makeMessage({ id: "m1", attempts: 0 })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(now),
      logger: logger(),
    });

    expect(result).toEqual({ processed: 1, sent: 0, failed: 0, pending: 1 });
    expect(repo.failedBatches).toEqual([]);
    expect(repo.retryBatches).toHaveLength(1);
    expect(repo.retryBatches[0]?.[0]?.id).toBe("m1");
    expect(repo.retryBatches[0]?.[0]?.leaseUntil).toEqual(LEASE);
    // Backoff base de 30 s para el primer intento.
    expect(repo.retryBatches[0]?.[0]?.nextAttemptAt.getTime()).toBe(
      now.getTime() + 30_000,
    );
    expect(logs[0]?.level).toBe("warn");
  });

  test("el backoff crece exponencialmente con el número de intento", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const repo = makeFakeRepo([makeMessage({ id: "m1", attempts: 2 })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(now),
      logger: logger(),
    });

    // El reclamo subió el contador: tercer intento → 30 s * 2^2.
    expect(repo.retryBatches[0]?.[0]?.nextAttemptAt.getTime()).toBe(
      now.getTime() + 120_000,
    );
  });

  test("un error no retryable falla la fila", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1" })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("550 permanent", false);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(result).toEqual({ processed: 1, sent: 0, failed: 1, pending: 0 });
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
    expect(repo.retryBatches).toEqual([]);
    expect(logs[0]?.level).toBe("error");
  });

  test("un error que no es EmailSendError también falla la fila", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1" })]);
    const sender = makeFakeSender(async () => {
      throw new Error("boom");
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(result.failed).toBe(1);
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
  });

  test("el tope de intentos termina los reintentos", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1", attempts: 4 })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    // El quinto reclamo es el último: la fila se falla, no se reprograma.
    expect(result).toEqual({ processed: 1, sent: 0, failed: 1, pending: 0 });
    expect(repo.retryBatches).toEqual([]);
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
  });

  test("el tope de intentos es inyectable", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1", attempts: 1 })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      maxAttempts: 2,
    });

    expect(result.failed).toBe(1);
    expect(repo.retryBatches).toEqual([]);
  });

  test("sigue reclamando hasta vaciar la cola (una ráfaga no queda atrás)", async () => {
    const rows = Array.from({ length: 25 }, (_, index) =>
      makeMessage({ id: `m${index}` }),
    );
    const repo = makeFakeRepo(rows);
    const sender = makeFakeSender();

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(result.processed).toBe(25);
    expect(result.sent).toBe(25);
    // Dos lotes con filas y un reclamo final que no trae nada (la cola ya
    // está vacía): el drenador sigue hasta que no queda nada reclamable.
    expect(repo.claimCalls).toHaveLength(3);
    expect(repo.claimCalls[0]?.limit).toBe(20);
    expect(repo.claimCalls[1]?.limit).toBe(20);
    expect(repo.sentBatches.map((batch) => batch.length)).toEqual([20, 5]);
  });

  test("respeta el tope de mensajes por corrida", async () => {
    const rows = Array.from({ length: 30 }, (_, index) =>
      makeMessage({ id: `m${index}` }),
    );
    const repo = makeFakeRepo(rows);
    const sender = makeFakeSender();

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      limit: 5,
    });

    expect(result.processed).toBe(5);
    expect(repo.claimCalls).toHaveLength(1);
    expect(repo.claimCalls[0]?.limit).toBe(5);
  });

  test("respeta el presupuesto de tiempo y no reclama filas que no alcanza", async () => {
    const rows = Array.from({ length: 100 }, (_, index) =>
      makeMessage({ id: `m${index}` }),
    );
    const repo = makeFakeRepo(rows);
    const sender = makeFakeSender();

    const result = await drainEmailSending({
      repository: repo,
      sender,
      // Cada lectura del reloj avanza 10 s: el presupuesto de 25 s se agota.
      clock: new FakeClock(new Date("2026-01-01T00:00:00.000Z"), 10_000),
      logger: logger(),
      maxDurationMs: 25_000,
    });

    expect(result.processed).toBeLessThan(100);
    expect(repo.claimCalls.length).toBeLessThan(5);
  });

  test("libera los leases vencidos antes de reclamar (recuperación)", async () => {
    const repo = makeFakeRepo([]);
    const sender = makeFakeSender();

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(repo.releaseCalls).toBe(1);
  });

  test("anota la referencia del proveedor de cada fila", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1" })]);
    const sender = makeFakeSender(async () => {}, "ses-message-id");

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(repo.sentBatches[0]?.[0]?.providerRef).toBe("ses-message-id");
  });

  test("mezcla retryable, failed y sent en una sola corrida", async () => {
    const repo = makeFakeRepo([
      makeMessage({ id: "m1" }),
      makeMessage({ id: "m2" }),
      makeMessage({ id: "m3" }),
    ]);
    let attempt = 0;
    const sender = makeFakeSender(async () => {
      attempt += 1;
      if (attempt === 1) throw new EmailSendError("4xx transient", true);
      if (attempt === 2) throw new Error("unexpected");
      // third succeeds
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(result).toEqual({ processed: 3, sent: 1, failed: 1, pending: 1 });
    expect(repo.sentBatches[0]?.map((row) => row.id)).toEqual(["m3"]);
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m2"]);
    expect(repo.retryBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
  });

  test("los logs no contienen to/subject/body (PRD §9)", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1" })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("5xx perm", false);
    });
    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain("user@example.com");
    expect(serialized).not.toContain("Tu código de acceso");
    expect(serialized).not.toContain("<p>Hola</p>");
  });
});
