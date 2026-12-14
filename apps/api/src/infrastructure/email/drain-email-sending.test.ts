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
import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
} from "./ses-email-sender";
import {
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CONCURRENCY,
  DEFAULT_LEASE_MS,
  drainEmailSending,
} from "./drain-email-sending";

/**
 * Tests unitarios del drenador. Usa fakes de repositorio, sender y clock; no
 * toca SMTP real ni base de datos.
 *
 * Cubre el reclamo con lease, el cierre por lote con el lease del reclamo,
 * el backoff con su tope de intentos, la liberación de leases vencidos y la
 * regla de no loguear `to`, `subject` ni `body` (S1, S3 y S7 de
 * `odd/tasks/email-queue-ses.md`).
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

type CloseKind = "sent" | "failed" | "retry";

/** El estado que el fake guarda de cada fila de la cola. */
type FakeRowStatus = "pending" | "processing" | "sent" | "failed";

interface FakeRepo extends EmailSendingRepository {
  readonly claimCalls: ClaimBatchOptions[];
  readonly sentBatches: EmailSendingClose[][];
  readonly failedBatches: EmailSendingClose[][];
  readonly retryBatches: EmailSendingRetry[][];
  readonly releaseCalls: number;
  /** El estado de la fila en la cola del fake. */
  statusOf(id: string): FakeRowStatus | undefined;
}

interface FakeRepoOptions {
  /** Avisa cada cierre aceptado (para observar el orden de las escrituras). */
  onClose?: (row: EmailSendingClose, kind: CloseKind) => void;
  /**
   * Simula la guarda de propiedad del repositorio real: el cierre solo
   * aplica si la fila conserva NUESTRO lease. Con la guarda activa, el fake
   * corre el barrido de leases vencidos antes de cada cierre, como el
   * sweeper del proceso.
   */
  ownership?: boolean;
  /** Reloj de la guarda (ms desde epoch). */
  now?: () => number;
  /** El lease que se lleva el reclamo. */
  leaseUntil?: (claimedAt: number, leaseMs: number) => Date;
}

/**
 * Repositorio en memoria: simula la cola (reclamar, cerrar, programar el
 * reintento, liberar leases vencidos).
 */
function makeFakeRepo(
  rows: EmailSending[],
  options: FakeRepoOptions = {},
): FakeRepo {
  const state = {
    pendingIds: rows.map((row) => row.id),
    rows: new Map(rows.map((row) => [row.id, { ...row }])),
    claimed: new Map<string, { status: FakeRowStatus; leaseUntil?: Date }>(),
    claimCalls: [] as ClaimBatchOptions[],
    sentBatches: [] as EmailSendingClose[][],
    failedBatches: [] as EmailSendingClose[][],
    retryBatches: [] as EmailSendingRetry[][],
    releaseCalls: 0,
  };

  const now = options.now ?? (() => Date.now());

  /**
   * El sweeper: una fila `processing` cuyo lease venció vuelve a la cola y
   * otro worker puede tomarla con un lease nuevo. Desde ese momento, el
   * cierre del worker viejo se rechaza.
   */
  function sweepExpiredLeases(): void {
    if (!options.ownership) return;
    const at = now();
    for (const [id, claimed] of state.claimed) {
      if (claimed.status !== "processing") continue;
      if (!claimed.leaseUntil || claimed.leaseUntil.getTime() > at) continue;
      claimed.status = "pending";
      claimed.leaseUntil = new Date(at + 60_000);
      if (!state.pendingIds.includes(id)) state.pendingIds.push(id);
    }
  }

  /**
   * Las filas que el worker todavía tiene: el lease es el token de
   * propiedad, como en el repositorio real.
   */
  function owned<T extends EmailSendingClose>(rowsToClose: T[]): T[] {
    if (!options.ownership) return rowsToClose;
    sweepExpiredLeases();
    return rowsToClose.filter((row) => {
      const claimed = state.claimed.get(row.id);
      if (!claimed || claimed.status !== "processing") return false;
      return claimed.leaseUntil?.getTime() === row.leaseUntil.getTime();
    });
  }

  function record<T extends EmailSendingClose>(
    kind: CloseKind,
    rowsToClose: T[],
    status: FakeRowStatus,
  ): T[] {
    const accepted = owned(rowsToClose);
    for (const row of accepted) {
      const claimed = state.claimed.get(row.id);
      if (claimed) claimed.status = status;
      options.onClose?.(row, kind);
    }
    return accepted;
  }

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
    statusOf(id: string): FakeRowStatus | undefined {
      const claimed = state.claimed.get(id);
      if (claimed) return claimed.status;
      return state.pendingIds.includes(id) ? "pending" : undefined;
    },
    async create() {
      throw new Error("no usado en este test");
    },
    async claimBatch(claimOptions: ClaimBatchOptions): Promise<EmailSending[]> {
      state.claimCalls.push(claimOptions);
      const taken = state.pendingIds.slice(0, claimOptions.limit);
      state.pendingIds = state.pendingIds.slice(claimOptions.limit);
      const at = now();
      // Como el repository real: el reclamo sube el contador de intentos y
      // reserva la fila con un lease.
      return taken.map((id) => {
        const row = state.rows.get(id)!;
        const leaseUntil =
          options.leaseUntil?.(at, claimOptions.leaseMs) ?? LEASE;
        state.claimed.set(id, { status: "processing", leaseUntil });
        return {
          ...row,
          status: "processing" as const,
          attempts: (row.attempts ?? 0) + 1,
          leaseUntil,
        };
      });
    },
    async markSentBatch(rowsToClose: EmailSendingClose[]): Promise<void> {
      const accepted = record("sent", rowsToClose, "sent");
      if (accepted.length > 0) state.sentBatches.push(accepted);
    },
    async markFailedBatch(rowsToClose: EmailSendingClose[]): Promise<void> {
      const accepted = record("failed", rowsToClose, "failed");
      if (accepted.length > 0) state.failedBatches.push(accepted);
    },
    async scheduleRetryBatch(rowsToClose: EmailSendingRetry[]): Promise<void> {
      const accepted = record("retry", rowsToClose, "pending");
      if (accepted.length > 0) state.retryBatches.push(accepted);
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

/** Una puerta que el test abre cuando quiere. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = () => resolve();
  });
  return { promise, open };
}

/** Espera a que la condición se cumpla; devuelve false si se agota el tiempo. */
async function waitFor(
  predicate: () => boolean,
  timeoutMs = 1_000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return true;
}

/** Reloj virtual: el test lo hace avanzar cuando quiere. */
class VirtualClock implements Clock {
  private current: number;

  constructor(start = 0) {
    this.current = start;
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current += ms;
  }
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
    expect(repo.claimCalls[0]?.limit).toBe(10);
    expect(repo.claimCalls[0]?.leaseMs).toBe(120_000);
    expect(sender.sent[0]).toEqual({
      from: "auth@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "<p>x</p>",
      html: "<p>x</p>",
    });
  });

  test("pasa la alternativa en texto plano cuando la fila la tiene", async () => {
    const repo = makeFakeRepo([
      makeMessage({ id: "m1", body: "<p>x</p>", text: "Tu código es 041283." }),
    ]);
    const sender = makeFakeSender();

    await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
    });

    expect(sender.sent[0]).toEqual({
      from: "auth@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "<p>x</p>",
      html: "<p>x</p>",
      text: "Tu código es 041283.",
    });
  });

  test("cierra cada fila del lote apenas termina su envío", async () => {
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
    // Un cierre por fila: ninguna espera a las otras.
    expect(repo.sentBatches).toHaveLength(3);
    expect(repo.sentBatches.every((batch) => batch.length === 1)).toBe(true);
    expect(repo.sentBatches.map((batch) => batch[0]?.id).sort()).toEqual([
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

  test("la fila usa el presupuesto de intentos que trae", async () => {
    // El presupuesto de la fila manda sobre el tope global: esta fila se
    // agota en su segundo intento, aunque el tope global sea de cinco.
    const repo = makeFakeRepo([
      makeMessage({ id: "m1", attempts: 1, maxAttempts: 2 }),
    ]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      maxAttempts: 5,
    });

    expect(result).toEqual({ processed: 1, sent: 0, failed: 1, pending: 0 });
    expect(repo.retryBatches).toEqual([]);
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
  });

  test("una fila sin presupuesto usa el tope global", async () => {
    const repo = makeFakeRepo([makeMessage({ id: "m1", attempts: 4 })]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      maxAttempts: 5,
    });

    // Sin presupuesto propio, la fila llega hasta el tope global.
    expect(result).toEqual({ processed: 1, sent: 0, failed: 1, pending: 0 });
    expect(repo.retryBatches).toEqual([]);
  });

  test("el presupuesto de una fila no cambia el de otra", async () => {
    const repo = makeFakeRepo([
      makeMessage({ id: "m1", attempts: 1, maxAttempts: 2 }),
      makeMessage({ id: "m2", attempts: 1 }),
    ]);
    const sender = makeFakeSender(async () => {
      throw new EmailSendError("ECONNREFUSED", true);
    });

    const result = await drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      maxAttempts: 5,
    });

    expect(result).toEqual({ processed: 2, sent: 0, failed: 1, pending: 1 });
    expect(repo.failedBatches[0]?.map((row) => row.id)).toEqual(["m1"]);
    expect(repo.retryBatches[0]?.map((row) => row.id)).toEqual(["m2"]);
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
    // Tres lotes con filas y un reclamo final vacío: el drenador sigue
    // hasta que no queda nada reclamable.
    expect(repo.claimCalls).toHaveLength(4);
    expect(repo.claimCalls[0]?.limit).toBe(10);
    expect(repo.claimCalls[1]?.limit).toBe(10);
    // Cada fila se cierra por separado.
    expect(repo.sentBatches).toHaveLength(25);
    expect(repo.sentBatches.every((batch) => batch.length === 1)).toBe(true);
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

  test("cierra la fila rápida mientras su hermana lenta se sigue mandando", async () => {
    const closed: string[] = [];
    const releaseSlow = gate();
    let slowFinished = false;

    const repo = makeFakeRepo(
      [
        makeMessage({ id: "fast", to: "fast@example.com" }),
        makeMessage({ id: "slow", to: "slow@example.com" }),
      ],
      { onClose: (row) => closed.push(row.id) },
    );
    const sender = makeFakeSender(async (message) => {
      if (message.to !== "slow@example.com") return;
      await releaseSlow.promise;
      slowFinished = true;
    });

    const drained = drainEmailSending({
      repository: repo,
      sender,
      clock: new FakeClock(),
      logger: logger(),
      chunkSize: 2,
      concurrency: 2,
      limit: 2,
    });

    // La fila rápida tiene que estar cerrada mientras la otra sigue en
    // vuelo: su referencia del proveedor existe antes de que termine el
    // lote.
    const closedInTime = await waitFor(() => closed.includes("fast"), 300);
    // La hermana lenta seguía en vuelo cuando se cerró la rápida.
    expect(slowFinished).toBe(false);
    releaseSlow.open();
    await drained;

    expect(closedInTime).toBe(true);
    expect(closed).toEqual(["fast", "slow"]);
    expect(slowFinished).toBe(true);
  });

  test("un lote que sobrevive su lease no pierde el cierre de las filas ya enviadas", async () => {
    const clock = new VirtualClock();
    const closed: string[] = [];
    let closedAt = -1;
    const releaseSlow = gate();

    const repo = makeFakeRepo(
      [
        makeMessage({ id: "quick", to: "quick@example.com" }),
        makeMessage({ id: "slow", to: "slow@example.com" }),
      ],
      {
        onClose: (row) => {
          closed.push(row.id);
          closedAt = clock.now().getTime();
        },
        ownership: true,
        now: () => clock.now().getTime(),
        leaseUntil: (claimedAt, leaseMs) => new Date(claimedAt + leaseMs),
      },
    );
    const sender = makeFakeSender(
      async (message) => {
        if (message.to !== "slow@example.com") return;
        await releaseSlow.promise;
      },
      "ses-ref",
    );

    const drained = drainEmailSending({
      repository: repo,
      sender,
      clock,
      logger: logger(),
      chunkSize: 2,
      concurrency: 2,
      limit: 2,
      leaseMs: 1_000,
    });

    const closedInTime = await waitFor(() => closed.includes("quick"), 300);
    // El lote se pasa del lease: el sweeper devuelve a la cola la fila que
    // todavía está en vuelo.
    clock.advance(1_500);
    releaseSlow.open();
    await drained;

    expect(closedInTime).toBe(true);
    expect(closed).toEqual(["quick"]);
    // El cierre sale en el mismo instante en que termina el envío: no
    // espera a nada del lote.
    expect(closedAt).toBe(0);
    expect(repo.sentBatches[0]?.[0]?.providerRef).toBe("ses-ref");
    expect(repo.statusOf("quick")).toBe("sent");
    // La fila que seguía en vuelo cuando venció el lease la pierde: hace
    // falta un lease que dure más que un envío (o renovar el lease).
    expect(repo.statusOf("slow")).toBe("pending");
  });
});

describe("los defaults del drenador", () => {
  // El peor caso de un envío es el adapter de producción agotando sus dos
  // timeouts: la cota sale de ahí y no de un número escrito a mano.
  const WORST_CASE_SEND_MS =
    DEFAULT_CONNECTION_TIMEOUT_MS + DEFAULT_REQUEST_TIMEOUT_MS;

  test("el lease por defecto aguanta el peor caso de un lote entero", () => {
    const waves = Math.ceil(DEFAULT_CHUNK_SIZE / DEFAULT_CONCURRENCY);

    expect(DEFAULT_LEASE_MS).toBeGreaterThanOrEqual(
      2 * waves * WORST_CASE_SEND_MS,
    );
  });
});
