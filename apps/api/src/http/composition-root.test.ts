import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { RequestOtp } from "../application/auth/request-otp";
import { EnqueueEmail } from "../application/email/enqueue-email";
import { emailKindPolicy } from "../infrastructure/email/email-kind-policy";
import type { EmailMessage } from "../domain/ports/email-sender";
import type { EmailDispatchTrigger } from "../domain/ports/email-dispatch";
import type {
  ClaimBatchOptions,
  EmailQueueMaintenanceRepository,
  EmailQueueRetention,
  EmailQueueStats,
  EmailSending,
  EmailSendingClose,
  EmailSendingRepository,
} from "../domain/ports/email-sending-repository";
import type { Database } from "../infrastructure/kysely/database";
import { KyselyLoginRepository } from "../infrastructure/kysely/login-repository";
import { KyselyTransactionManager } from "../infrastructure/kysely/transaction-manager";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { describeIntegration, openTestDatabase } from "../infrastructure/kysely/test-db.helper";
import type { EmailDrainLogger } from "./composition-root";

/**
 * El módulo de la base de datos se intercepta para contar los pools que se
 * abren: armar el root del proceso abre uno, y el test tiene que poder
 * afirmar que importar el módulo NO lo abre.
 */
const databaseModule = await import("../infrastructure/kysely/database");
const realCreateDatabase = databaseModule.createDatabase;
let poolCreations = 0;
mock.module("../infrastructure/kysely/database", () => ({
  createDatabase: (url?: string) => {
    poolCreations += 1;
    return realCreateDatabase(url);
  },
}));

// `nitro/runtime` solo existe dentro de un build de nitro: el plugin se
// importa con su `defineNitroPlugin` de mentira.
mock.module("nitro/runtime", () => ({
  defineNitroPlugin: (plugin: unknown) => plugin,
}));

const {
  closeProcessResources,
  createCompositionRoot,
  DEFAULT_CONTENT_RETENTION_MS,
  DEFAULT_ROW_RETENTION_MS,
  describeSmtpTarget,
  EmailDrainWorker,
  ensureProcessRoot,
  healthPayload,
  installShutdownHandlers,
  parseDrainIntervalMs,
  parseRetentionMs,
  runEmailQueueRetention,
  shutdownProcess,
  startEmailSweeper,
} = await import("./composition-root");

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

  test("la referencia del proveedor que devuelve el sender queda en la fila", async () => {
    const repo = makeFakeRepo([makeRow()]);
    const worker = new EmailDrainWorker({
      repository: repo,
      sender: {
        async send() {
          return { providerRef: "ses-message-id" };
        },
      },
    });

    worker.request();
    await waitFor(() => repo.sentRows.length === 1);

    expect(repo.sentRows[0]?.providerRef).toBe("ses-message-id");
  });
});

describe("el apagado del proceso", () => {
  function fakeApp() {
    const hooks: Record<string, () => Promise<void>> = {};
    return {
      hooks: {
        hook(name: string, fn: () => void) {
          hooks[name] = fn as () => Promise<void>;
          return () => {};
        },
      },
      hooksByName: hooks,
    };
  }

  test("el hook close cierra los recursos del proceso", async () => {
    const app = fakeApp();
    let closed = 0;

    installShutdownHandlers(app, async () => {
      closed += 1;
    });

    expect(typeof app.hooksByName.close).toBe("function");
    await app.hooksByName.close!();
    expect(closed).toBe(1);
  });

  test("el apagado por señal queda registrado y se puede deshacer", () => {
    const app = fakeApp();
    const before = process.listenerCount("SIGTERM");

    const uninstall = installShutdownHandlers(app, async () => {});
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);

    uninstall();
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  test("el proceso sale aunque el cierre no termine", async () => {
    const exits: number[] = [];

    await shutdownProcess(
      () => new Promise<void>(() => {}),
      (code) => exits.push(code),
      20,
    );

    expect(exits).toEqual([0]);
  });

  test("un cierre que termina no espera al timeout", async () => {
    const exits: number[] = [];
    const started = Date.now();

    await shutdownProcess(async () => {}, (code) => exits.push(code), 5_000);

    expect(exits).toEqual([0]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("el root del proceso", () => {
  test("importar el módulo no abre un pool", async () => {
    const registry = globalThis as typeof globalThis & {
      __crmHomeCompositionRoot?: unknown;
    };
    const originalRoot = registry.__crmHomeCompositionRoot;
    const poolsBefore = poolCreations;

    delete registry.__crmHomeCompositionRoot;
    try {
      const specifier = "./composition-root.ts?sin-pool=1";
      await import(specifier);

      // Importar el módulo no arma el root: no hay pool, no hay base.
      expect(poolCreations).toBe(poolsBefore);
      expect(registry.__crmHomeCompositionRoot).toBeUndefined();
    } finally {
      registry.__crmHomeCompositionRoot = originalRoot;
    }
  });
});

describe("el plugin de nitro", () => {
  const registry = globalThis as typeof globalThis & {
    __crmHomeCompositionRoot?: unknown;
  };

  afterEach(async () => {
    await closeProcessResources();
    delete registry.__crmHomeCompositionRoot;
  });

  test("guarda el handle que deshace el apagado", async () => {
    const { default: plugin } = await import("../../plugins/close-composition-root");
    const listenersBefore = process.listenerCount("SIGTERM");
    const hooks: Record<string, Array<() => void>> = {};
    const app = {
      hooks: {
        hook(name: string, fn: () => void) {
          (hooks[name] ??= []).push(fn);
          return () => {};
        },
      },
    };

    (plugin as unknown as (app: unknown) => void)(app);

    expect(process.listenerCount("SIGTERM")).toBe(listenersBefore + 1);

    // El runtime cierra: el plugin suelta lo que instaló.
    for (const hook of hooks.close ?? []) hook();

    expect(process.listenerCount("SIGTERM")).toBe(listenersBefore);
  });

  test("el root del proceso se arma cuando arranca el runtime", async () => {
    const { default: plugin } = await import("../../plugins/close-composition-root");
    const app = {
      hooks: {
        hook() {
          return () => {};
        },
      },
    };

    delete registry.__crmHomeCompositionRoot;
    (plugin as unknown as (app: unknown) => void)(app);

    expect(registry.__crmHomeCompositionRoot).toBeDefined();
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

  test("PRESERVE: la retencion no evita que el barrido pida un drenaje", async () => {
    let calls = 0;
    const trigger: EmailDispatchTrigger = {
      request: () => {
        calls += 1;
      },
    };

    const handle = startEmailSweeper(trigger, {
      intervalMs: 10,
      onSweep: async () => {},
    });
    expect(calls).toBe(1);

    await sleep(80);
    handle.stop();

    expect(calls).toBeGreaterThan(2);
  });

  test("la retencion corre en cada tick", async () => {
    let sweeps = 0;
    const trigger: EmailDispatchTrigger = { request: () => {} };

    const handle = startEmailSweeper(trigger, {
      intervalMs: 10,
      onSweep: async () => {
        sweeps += 1;
      },
    });
    await sleep(80);
    handle.stop();

    expect(sweeps).toBeGreaterThan(1);
  });

  test("una retencion que falla no tapa el drenaje", async () => {
    let calls = 0;
    const trigger: EmailDispatchTrigger = {
      request: () => {
        calls += 1;
      },
    };
    const { logger } = makeCapturingLogger();

    const handle = startEmailSweeper(trigger, {
      intervalMs: 10,
      logger,
      onSweep: async () => {
        throw new Error("la base no responde");
      },
    });
    await sleep(80);
    handle.stop();

    expect(calls).toBeGreaterThan(2);
  });
});

interface FakeQueueRow {
  to: string;
  subject: string;
  body: string;
  status: "pending" | "processing" | "failed";
  ageMs: number;
}

/**
 * Un repositorio de cola falso: las filas que "tiene" llevan destinatario,
 * asunto y cuerpo, para que el test del log sea el que los eche.
 */
function makeFakeQueueRepo(rows: FakeQueueRow[]): {
  repository: EmailQueueMaintenanceRepository;
  purges: EmailQueueRetention[];
} {
  const purges: EmailQueueRetention[] = [];
  return {
    purges,
    repository: {
      async purgeExpired(retention: EmailQueueRetention) {
        purges.push(retention);
        return { cleared: 1, deleted: 2 };
      },
      async queueStats(): Promise<EmailQueueStats> {
        return {
          oldestClaimableAgeMs: Math.max(...rows.map((row) => row.ageMs)),
          pending: rows.filter((row) => row.status === "pending").length,
          processing: rows.filter((row) => row.status === "processing").length,
          failed: rows.filter((row) => row.status === "failed").length,
        };
      },
    },
  };
}

function makeCapturingLogger(): {
  logger: EmailDrainLogger;
  lines: string[];
} {
  const lines: string[] = [];
  return {
    lines,
    logger: {
      info: (message: string) => {
        lines.push(message);
      },
      error: (message: string) => {
        lines.push(message);
      },
    },
  };
}

describe("la retencion de la cola", () => {
  test("deja la edad de la cola y los contadores en el log, sin destinatario ni cuerpo", async () => {
    const rows: FakeQueueRow[] = [
      {
        to: "user@example.com",
        subject: "Tu codigo de acceso",
        body: "<p>041283</p>",
        status: "pending",
        ageMs: 600_000,
      },
      {
        to: "otro@example.com",
        subject: "Tu codigo de acceso",
        body: "<p>041283</p>",
        status: "processing",
        ageMs: 10_000,
      },
      {
        to: "tercero@example.com",
        subject: "Tu codigo de acceso",
        body: "<p>041283</p>",
        status: "failed",
        ageMs: 10_000,
      },
    ];
    const { repository, purges } = makeFakeQueueRepo(rows);
    const { logger, lines } = makeCapturingLogger();
    const retention: EmailQueueRetention = {
      contentTtlMs: 3_600_000,
      rowTtlMs: 2_592_000_000,
    };

    const result = await runEmailQueueRetention({ repository, retention, logger });

    expect(purges).toEqual([retention]);
    expect(result.purge).toEqual({ cleared: 1, deleted: 2 });
    expect(result.stats.oldestClaimableAgeMs).toBe(600_000);

    const line = lines.join("\n");
    expect(line).toContain("oldestClaimableAgeMs=600000");
    expect(line).toContain("pending=1");
    expect(line).toContain("processing=1");
    expect(line).toContain("failed=1");
    // Ni destinatario, ni asunto, ni cuerpo.
    expect(line).not.toContain("user@example.com");
    expect(line).not.toContain("otro@example.com");
    expect(line).not.toContain("Tu codigo de acceso");
    expect(line).not.toContain("041283");
  });

  test("las ventanas por defecto son una hora y treinta dias", () => {
    expect(DEFAULT_CONTENT_RETENTION_MS).toBe(60 * 60 * 1000);
    expect(DEFAULT_ROW_RETENTION_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });
});

describe("parseRetentionMs", () => {
  test("sin valor cae al default", () => {
    expect(parseRetentionMs(undefined, 3_600_000)).toBe(3_600_000);
    expect(parseRetentionMs("", 3_600_000)).toBe(3_600_000);
  });

  test("un valor numerico se respeta", () => {
    expect(parseRetentionMs("5000", 3_600_000)).toBe(5000);
  });

  test("un valor no numerico o no positivo cae al default", () => {
    expect(parseRetentionMs("una-hora", 3_600_000)).toBe(3_600_000);
    expect(parseRetentionMs("0", 3_600_000)).toBe(3_600_000);
    expect(parseRetentionMs("-1", 3_600_000)).toBe(3_600_000);
  });
});

describe("el payload de health", () => {
  test("sin cifras de la cola el payload es el de siempre", () => {
    const payload = healthPayload({
      status: "ok",
      timestamp: "2026-01-01T00:00:00.000Z",
    });

    expect(payload).toEqual({
      status: "ok",
      timestamp: "2026-01-01T00:00:00.000Z",
    });
  });

  test("con cifras de la cola el payload las suma", () => {
    const payload = healthPayload(
      { status: "ok", timestamp: "2026-01-01T00:00:00.000Z" },
      {
        oldestClaimableAgeMs: 600_000,
        pending: 1,
        processing: 0,
        failed: 0,
      },
    );

    expect(payload.status).toBe("ok");
    expect(payload.emailQueue).toEqual({
      oldestClaimableAgeMs: 600_000,
      pending: 1,
      processing: 0,
      failed: 0,
    });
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
    const emailSendingRepository = {
      create: async () => {
        throw new Error("email_sending insert failed");
      },
      claimBatch: async () => [],
      markSentBatch: async () => {},
      markFailedBatch: async () => {},
      scheduleRetryBatch: async () => {},
      releaseExpiredLeases: async () => 0,
    };
    const enqueueEmail = new EnqueueEmail({
      clock: { now: () => new Date() },
      idGenerator: { generate: () => crypto.randomUUID() },
      emailSendingRepository,
      emailTemplateRenderer: {
        render: async () => ({
          subject: "Tu código de acceso",
          html: "<p>Código:</p>",
          text: "Código:",
        }),
      },
      policyFor: emailKindPolicy,
    });
    const useCase = new RequestOtp({
      clock: { now: () => new Date() },
      idGenerator: { generate: () => crypto.randomUUID() },
      otpGenerator: { generate: () => "041283" },
      loginRepository: new KyselyLoginRepository(db),
      enqueueEmail,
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

describe("la composicion root con el barrido prendido", () => {
  test("las ventanas de retencion por defecto ya estan cuando el barrido arranca", async () => {
    // Una base que no existe: el barrido arranca (y falla al preguntar),
    // pero lo que se prueba es que las ventanas por defecto ya estan
    // disponibles cuando el drain queda prendido.
    const root = createCompositionRoot({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://crm:crm@127.0.0.1:1/ninguna_test",
    });

    try {
      const response = await root.app.fetch(
        new Request("http://localhost/health"),
      );

      expect(response.status).toBe(200);
    } finally {
      await root.close();
    }
  });

  test("el root del proceso arranca con el drenaje prendido", async () => {
    // El root ya no se arma al IMPORTAR el módulo: lo arma el runtime (el
    // plugin de nitro) o la primera petición. Con el drenaje prendido, el
    // barrido tiene que arrancar igual: si algo que usa
    // `createCompositionRoot` quedara sin inicializar, la app no arranca.
    const registry = globalThis as typeof globalThis & {
      __crmHomeCompositionRoot?: unknown;
    };
    const originalRoot = registry.__crmHomeCompositionRoot;
    const previousNodeEnv = process.env.NODE_ENV;
    const previousDatabaseUrl = process.env.DATABASE_URL;

    delete registry.__crmHomeCompositionRoot;
    process.env.NODE_ENV = "production";
    // Una base que no responde: el root se arma igual (que es lo que se
    // prueba) y no se toca ninguna fila.
    process.env.DATABASE_URL = "postgres://crm:crm@127.0.0.1:1/ninguna_test";

    try {
      const root = ensureProcessRoot();

      const response = await root.app.fetch(
        new Request("http://localhost/health"),
      );
      expect(response.status).toBe(200);
    } finally {
      await closeProcessResources();
      registry.__crmHomeCompositionRoot = originalRoot;
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
    }
  });
});

describeIntegration("el endpoint de health (integration)", () => {
  test("GET /health responde 200 con el estado y la marca de tiempo", async () => {
    const root = createCompositionRoot({
      NODE_ENV: "test",
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    });

    try {
      const response = await root.app.fetch(
        new Request("http://localhost/health"),
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.status).toBe("ok");
      expect(body.timestamp).toBeString();
      // Sin un barrido todavía no hay cifras de la cola: el payload es el de
      // siempre.
      expect(body.emailQueue).toBeUndefined();
    } finally {
      await root.close();
    }
  });
});

describeIntegration("el endpoint de eventos de SES (integration)", () => {
  const TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:ses";

  function envelopeFor(): Record<string, unknown> {
    return {
      Type: "Notification",
      MessageId: "sns-1",
      TopicArn: TOPIC_ARN,
      Timestamp: "2026-01-01T00:00:00.000Z",
      Message: JSON.stringify({
        eventType: "Delivery",
        mail: { messageId: "referencia-que-no-existe" },
      }),
      SignatureVersion: "1",
      Signature: "Zm9ybmdl",
      SigningCertURL:
        "https://sns.us-east-1.amazonaws.com/SimpleNotificationService.pem",
    };
  }

  test("el endpoint está montado y un sobre sin firma válida no cambia nada", async () => {
    const root = createCompositionRoot({
      NODE_ENV: "test",
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
      SES_EVENTS_TOPIC_ARN: TOPIC_ARN,
    });

    try {
      const response = await root.app.fetch(
        new Request("http://localhost/webhooks/ses", {
          method: "POST",
          body: JSON.stringify(envelopeFor()),
        }),
      );

      expect(response.status).toBe(403);
    } finally {
      await root.close();
    }
  });

  test("sin SES_EVENTS_TOPIC_ARN el endpoint no se monta", async () => {
    const root = createCompositionRoot({
      NODE_ENV: "test",
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    });

    try {
      const response = await root.app.fetch(
        new Request("http://localhost/webhooks/ses", {
          method: "POST",
          body: JSON.stringify(envelopeFor()),
        }),
      );

      expect(response.status).toBe(404);
    } finally {
      await root.close();
    }
  });
});
