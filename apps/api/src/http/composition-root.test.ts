import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { describeSmtpTarget, EmailDrainWorker, parseDrainIntervalMs, startEmailSweeper } from "./composition-root";
import { RequestOtp } from "../application/auth/request-otp";
import type { EmailMessage } from "../domain/ports/email-sender";
import type { EmailDispatchTrigger } from "../domain/ports/email-dispatch";
import type {
  ClaimBatchOptions,
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
} from "../domain/ports/email-sending-repository";
import type { Database } from "../infrastructure/kysely/database";
import { KyselyLoginRepository } from "../infrastructure/kysely/login-repository";
import { KyselyTransactionManager } from "../infrastructure/kysely/transaction-manager";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { describeIntegration, openTestDatabase } from "../infrastructure/kysely/test-db.helper";

describe("describeSmtpTarget", () => {
  test("sin target cae al fallback de consola", () => {
    expect(describeSmtpTarget(undefined)).toBe("console-fallback");
    expect(describeSmtpTarget("")).toBe("console-fallback");
  });

  test("URL con credenciales muestra solo host:puerto", () => {
    const described = describeSmtpTarget(
      "smtp://audituser:aud1tpass@mail.invalid:587",
    );
    expect(described).toBe("smtp://mail.invalid:587");
    expect(described).not.toContain("aud1tpass");
    expect(described).not.toContain("audituser");
  });

  test("host suelto sin esquema se normaliza a URL smtp", () => {
    expect(describeSmtpTarget("mail.invalid:587")).toBe(
      "smtp://mail.invalid:587",
    );
  });

  test("host con userinfo defensivamente redactado", () => {
    const described = describeSmtpTarget("user:pass@mail.invalid:587");
    expect(described).toBe("smtp://mail.invalid:587");
  });

  test("target no parseable no devuelve el valor crudo", () => {
    const described = describeSmtpTarget("smtp://ho st:12 3");
    expect(described).toBe("configurado (target no parseable)");
  });
});

const LEASE = new Date("2026-01-01T00:01:00.000Z");

function makeRow(overrides: Partial<EmailSending> = {}): EmailSending {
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
  /** Llamadas a `releaseExpiredLeases`: una por corrida del drenaje. */
  readonly releaseCalls: number;
  /** Filas reclamadas. */
  readonly claimed: number;
  /** Filas cerradas como enviadas. */
  readonly sentRows: EmailSendingClose[];
  /** Encola una fila que el camino rápido no vio. */
  push(row: EmailSending): void;
  /** Bloquea el reclamo hasta que se resuelva la promise. */
  blockUntil(promise: Promise<void>): void;
}

function makeFakeRepo(rows: EmailSending[] = []): FakeRepo {
  const state = {
    pending: [...rows],
    releaseCalls: 0,
    claimed: 0,
    sentRows: [] as EmailSendingClose[],
    gate: null as Promise<void> | null,
  };

  return {
    get releaseCalls() {
      return state.releaseCalls;
    },
    get claimed() {
      return state.claimed;
    },
    get sentRows() {
      return state.sentRows;
    },
    push(row: EmailSending) {
      state.pending.push(row);
    },
    blockUntil(promise: Promise<void>) {
      state.gate = promise;
    },
    async create() {
      throw new Error("no usado en este test");
    },
    async claimBatch(options: ClaimBatchOptions): Promise<EmailSending[]> {
      if (state.gate) await state.gate;
      const taken = state.pending.slice(0, options.limit);
      state.pending = state.pending.slice(options.limit);
      state.claimed += taken.length;
      return taken.map((row) => ({
        ...row,
        status: "processing",
        attempts: 1,
        leaseUntil: LEASE,
      }));
    },
    async markSentBatch(rows: EmailSendingClose[]): Promise<void> {
      state.sentRows.push(...rows);
    },
    async markFailedBatch(): Promise<void> {},
    async scheduleRetryBatch(): Promise<void> {},
    async releaseExpiredLeases(): Promise<number> {
      state.releaseCalls += 1;
      return 0;
    },
  };
}

function makeFakeSender(): { sender: { send(message: EmailMessage): Promise<void> }; sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    sent,
    sender: {
      async send(message: EmailMessage): Promise<void> {
        sent.push(message);
      },
    },
  };
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(
  condition: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error("waitFor: la condición no se cumplió");
    }
    await sleep(5);
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("EmailDrainWorker", () => {
  test("un trigger durante un drain en curso no arranca un segundo drain", async () => {
    const gate = deferred();
    const repo = makeFakeRepo([makeRow()]);
    repo.blockUntil(gate.promise);
    const { sender, sent } = makeFakeSender();
    const worker = new EmailDrainWorker({ repository: repo, sender });

    worker.request();
    await waitFor(() => repo.releaseCalls === 1);
    expect(repo.claimed).toBe(0);

    worker.request();
    await sleep(20);
    expect(repo.releaseCalls).toBe(1);

    gate.resolve();
    await waitFor(() => repo.releaseCalls === 2);
    expect(sent).toHaveLength(1);
  });

  test("cincuenta solicitudes producen uno o dos drenajes", async () => {
    const repo = makeFakeRepo();
    const { sender } = makeFakeSender();
    const worker = new EmailDrainWorker({ repository: repo, sender });

    for (let i = 0; i < 50; i += 1) {
      worker.request();
    }
    await waitFor(() => repo.releaseCalls >= 2);

    expect(repo.releaseCalls).toBeGreaterThanOrEqual(1);
    expect(repo.releaseCalls).toBeLessThanOrEqual(2);
  });

  test("el barrido recupera la fila que el camino rápido no vio", async () => {
    const repo = makeFakeRepo();
    const { sender, sent } = makeFakeSender();
    const worker = new EmailDrainWorker({ repository: repo, sender });

    worker.request();
    await waitFor(() => repo.releaseCalls === 1);
    expect(sent).toHaveLength(0);

    repo.push(makeRow({ id: "msg-2" }));
    worker.request();
    await waitFor(() => sent.length === 1);

    expect(sent[0]!.to).toBe("user@example.com");
    expect(repo.sentRows).toHaveLength(1);
  });
});

describe("parseDrainIntervalMs", () => {
  test("sin valor el barrido corre cada minuto", () => {
    expect(parseDrainIntervalMs(undefined)).toBe(60_000);
    expect(parseDrainIntervalMs("")).toBe(60_000);
  });

  test("un valor numérico se respeta", () => {
    expect(parseDrainIntervalMs("5000")).toBe(5000);
  });

  test("un valor no numérico cae al default", () => {
    expect(parseDrainIntervalMs("cada-minuto")).toBe(60_000);
  });

  test("un valor no positivo cae al default", () => {
    expect(parseDrainIntervalMs("0")).toBe(60_000);
    expect(parseDrainIntervalMs("-1")).toBe(60_000);
  });
});

describe("startEmailSweeper", () => {
  test("dispara al boot y en cada intervalo", async () => {
    let calls = 0;
    const trigger: EmailDispatchTrigger = {
      request: () => {
        calls += 1;
      },
    };

    const handle = startEmailSweeper(trigger, { intervalMs: 10 });
    expect(calls).toBe(1);

    await sleep(80);
    handle.stop();

    expect(calls).toBeGreaterThan(2);
  });
});

describeIntegration("encolado del email (integration)", () => {
  let db: Database;

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  afterAll(async () => {
    if (!db) return;
    await cleanupAuthTables(db);
    await db.destroy();
  });

  test("si el insert del email falla, no queda el login en la base", async () => {
    const email = `atomic-${Date.now()}@example.com`;
    const transactionManager = new KyselyTransactionManager(db);
    const useCase = new RequestOtp({
      clock: { now: () => new Date() },
      idGenerator: { generate: () => crypto.randomUUID() },
      otpGenerator: { generate: () => "041283" },
      loginRepository: new KyselyLoginRepository(db),
      emailSendingRepository: {
        create: async () => {
          throw new Error("email_sending insert failed");
        },
        claimBatch: async () => [],
        markSentBatch: async () => {},
        markFailedBatch: async () => {},
        scheduleRetryBatch: async () => {},
        releaseExpiredLeases: async () => 0,
      },
      emailTemplateRenderer: {
        renderOtp: async () => ({
          subject: "Tu código de acceso",
          html: "<p>Código:</p>",
          text: "Código:",
        }),
      },
      transactionManager,
    });

    await expect(useCase.execute({ email })).rejects.toThrow();

    const login = await db
      .selectFrom("login")
      .selectAll()
      .where("logi_email", "=", email)
      .executeTakeFirst();
    expect(login).toBeUndefined();
  });
});
