import { describe, expect, test } from "bun:test";
import { RateLimitedError } from "./errors";
import { RequestOtp } from "./request-otp";
import { EnqueueEmail } from "../email/enqueue-email";
import { emailKindPolicy } from "../../infrastructure/email/email-kind-policy";
import type { EmailDispatchTrigger } from "../../domain/ports/email-dispatch";
import type {
  EmailSending,
  EmailSendingRepository,
} from "../../domain/ports/email-sending-repository";
import type {
  EmailTemplateRenderer,
  RenderedEmail,
} from "../../domain/ports/email-template-renderer";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { Login, LoginRepository } from "../../domain/ports/login-repository";
import type { OtpGenerator } from "../../domain/ports/otp-generator";
import type { Clock } from "../../domain/ports/clock";
import type { Transaction } from "../../domain/ports/transaction";
import type { TransactionManager } from "../../domain/ports/transaction-manager";

class FixedClock implements Clock {
  constructor(private readonly time: Date) {}
  now(): Date {
    return new Date(this.time);
  }
}

class FakeIdGenerator implements IdGenerator {
  private counter = 0;
  generate(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}

class FakeOtpGenerator implements OtpGenerator {
  constructor(private readonly code: string = "041283") {}
  generate(): string {
    return this.code;
  }
}

class FakeEmailTemplateRenderer implements EmailTemplateRenderer {
  constructor(private readonly rendered: RenderedEmail) {}

  async render(_kind: string, payload: unknown): Promise<RenderedEmail> {
    const code = (payload as { code?: string }).code ?? "";
    return {
      subject: `${this.rendered.subject} ${code}`,
      html: `<html><body>${this.rendered.html} ${code}</body></html>`,
      text: `${this.rendered.text} ${code}`,
    };
  }
}

/**
 * Transaction manager de mentira: las escrituras se anotan y solo se aplican
 * si el trabajo termina bien. Un fallo las descarta (rollback).
 */
class FakeTransactionManager implements TransactionManager {
  readonly events: string[];
  commits = 0;
  private pending: Array<() => void> = [];

  constructor(events: string[] = []) {
    this.events = events;
  }

  async run<T>(work: (trx: Transaction) => Promise<T>): Promise<T> {
    const trx = {} as Transaction;
    this.pending = [];
    try {
      const result = await work(trx);
      for (const commit of this.pending) commit();
      this.commits += 1;
      this.events.push("commit");
      return result;
    } finally {
      this.pending = [];
    }
  }

  stage(commit: () => void): void {
    this.pending.push(commit);
  }
}

class InMemoryLoginRepository implements LoginRepository {
  readonly logins: Login[] = [];
  /** La transacción con la que se escribió cada login. */
  readonly trxTokens: Array<Transaction | undefined> = [];

  constructor(private readonly tx?: FakeTransactionManager) {}

  async create(login: Login, trx?: Transaction): Promise<void> {
    this.trxTokens.push(trx);
    const write = (): void => {
      this.logins.push({ ...login });
    };
    if (trx && this.tx) {
      this.tx.stage(write);
      return;
    }
    write();
  }

  async findLatestByEmail(_email: string): Promise<Login | undefined> {
    return undefined;
  }

  async incrementAttempts(_id: string): Promise<void> {}

  async markConsumed(_id: string): Promise<void> {}

  async countRecentByEmail(email: string, since: Date): Promise<number> {
    return this.logins.filter(
      (l) => l.email === email && l.createdAt >= since,
    ).length;
  }
}

/**
 * Doble en memoria del puerto de la cola. `RequestOtp` solo usa `create`;
 * el resto del API (el reclamo y los cierres) es del worker y no lo usa
 * este caso de uso.
 */
class InMemoryEmailSendingRepository implements EmailSendingRepository {
  readonly messages: EmailSending[] = [];
  readonly trxTokens: Array<Transaction | undefined> = [];
  /** Hace fallar el insert para probar el rollback. */
  failOnCreate = false;

  constructor(private readonly tx?: FakeTransactionManager) {}

  async create(message: EmailSending, trx?: Transaction): Promise<void> {
    this.trxTokens.push(trx);
    if (this.failOnCreate) {
      throw new Error("email_sending insert failed");
    }
    const write = (): void => {
      this.messages.push({ ...message });
    };
    if (trx && this.tx) {
      this.tx.stage(write);
      return;
    }
    write();
  }

  async claimBatch(): Promise<EmailSending[]> {
    return [];
  }

  async markSentBatch(): Promise<void> {}

  async markFailedBatch(): Promise<void> {}

  async scheduleRetryBatch(): Promise<void> {}

  async releaseExpiredLeases(): Promise<number> {
    return 0;
  }
}

/**
 * Disparador de mentira: el envío que arranca nunca termina, así que si la
 * solicitud lo esperara el test quedaría colgado.
 */
class RecordingTrigger implements EmailDispatchTrigger {
  calls = 0;

  constructor(private readonly events?: string[]) {}

  request(): void {
    this.calls += 1;
    this.events?.push("dispatch");
    void new Promise<void>(() => {});
  }
}

function createUseCase(overrides: {
  clock?: Clock;
  idGenerator?: IdGenerator;
  otpGenerator?: OtpGenerator;
  emailTemplateRenderer?: EmailTemplateRenderer;
  loginRepository?: InMemoryLoginRepository;
  emailSendingRepository?: InMemoryEmailSendingRepository;
  transactionManager?: FakeTransactionManager;
  emailDispatchTrigger?: RecordingTrigger;
  events?: string[];
} = {}) {
  const now = new Date("2025-01-15T12:00:00.000Z");
  const events = overrides.events ?? [];
  const transactionManager =
    overrides.transactionManager ?? new FakeTransactionManager(events);
  const loginRepository =
    overrides.loginRepository ??
    new InMemoryLoginRepository(transactionManager);
  const emailSendingRepository =
    overrides.emailSendingRepository ??
    new InMemoryEmailSendingRepository(transactionManager);
  const emailDispatchTrigger =
    overrides.emailDispatchTrigger ?? new RecordingTrigger(events);
  const idGenerator = overrides.idGenerator ?? new FakeIdGenerator();
  const emailTemplateRenderer =
    overrides.emailTemplateRenderer ??
    new FakeEmailTemplateRenderer({
      subject: "Tu código de acceso",
      html: "<p>Código:</p>",
      text: "Código:",
    });
  const enqueueEmail = new EnqueueEmail({
    clock: overrides.clock ?? new FixedClock(now),
    idGenerator,
    emailSendingRepository,
    emailTemplateRenderer,
    policyFor: emailKindPolicy,
  });
  return {
    now,
    events,
    transactionManager,
    loginRepository,
    emailSendingRepository,
    emailDispatchTrigger,
    useCase: new RequestOtp({
      clock: overrides.clock ?? new FixedClock(now),
      idGenerator,
      otpGenerator: overrides.otpGenerator ?? new FakeOtpGenerator(),
      enqueueEmail,
      loginRepository,
      transactionManager,
      emailDispatchTrigger,
    }),
  };
}

describe("RequestOtp", () => {
  test("solicitud válida persiste login y encola email", async () => {
    const { useCase, loginRepository, emailSendingRepository } = createUseCase();

    const result = await useCase.execute({ email: "Ana@Example.com" });

    expect(result).toEqual({ ok: true });
    expect(loginRepository.logins).toHaveLength(1);
    const login = loginRepository.logins[0]!;
    expect(login.email).toBe("ana@example.com");
    expect(login.code).toBe("041283");
    expect(login.attempts).toBe(0);
    expect(emailSendingRepository.messages).toHaveLength(1);
    expect(emailSendingRepository.messages[0]!.to).toBe("ana@example.com");
    expect(emailSendingRepository.messages[0]!.loginId).toBe(login.id);
  });

  test("email se normaliza a minúsculas", async () => {
    const { useCase, loginRepository } = createUseCase();

    await useCase.execute({ email: "ANA@EXAMPLE.COM" });

    expect(loginRepository.logins[0]!.email).toBe("ana@example.com");
  });

  test("permite hasta 3 envíos por hora", async () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const loginRepository = new InMemoryLoginRepository();
    const { useCase } = createUseCase({ clock: new FixedClock(now), loginRepository });

    await useCase.execute({ email: "ana@example.com" });
    await useCase.execute({ email: "ana@example.com" });
    await useCase.execute({ email: "ana@example.com" });

    expect(loginRepository.logins).toHaveLength(3);
  });

  test("rechaza el 4.º envío dentro de una hora con RateLimitedError", async () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const loginRepository = new InMemoryLoginRepository();
    const { useCase, emailSendingRepository } = createUseCase({
      clock: new FixedClock(now),
      loginRepository,
    });

    await useCase.execute({ email: "ana@example.com" });
    await useCase.execute({ email: "ana@example.com" });
    await useCase.execute({ email: "ana@example.com" });

    await expect(useCase.execute({ email: "ana@example.com" })).rejects.toThrow(
      RateLimitedError,
    );
    expect(loginRepository.logins).toHaveLength(3);
    expect(emailSendingRepository.messages).toHaveLength(3);
  });

  test("rate-limit no crea filas en login ni email_sending", async () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const loginRepository = new InMemoryLoginRepository();
    const emailSendingRepository = new InMemoryEmailSendingRepository();
    const { useCase } = createUseCase({
      clock: new FixedClock(now),
      loginRepository,
      emailSendingRepository,
    });

    for (let i = 0; i < 3; i += 1) {
      await useCase.execute({ email: "ana@example.com" });
    }
    const beforeLimit = loginRepository.logins.length;

    await expect(useCase.execute({ email: "ana@example.com" })).rejects.toThrow();

    expect(loginRepository.logins).toHaveLength(beforeLimit);
    expect(emailSendingRepository.messages).toHaveLength(beforeLimit);
  });

  test("expiresAt es exactamente now + 10 minutos", async () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const { useCase, loginRepository } = createUseCase({
      clock: new FixedClock(now),
    });

    await useCase.execute({ email: "ana@example.com" });

    expect(loginRepository.logins[0]!.expiresAt.getTime()).toBe(
      now.getTime() + 10 * 60 * 1000,
    );
  });

  test("asunto y cuerpo del email provienen del renderer", async () => {
    const { useCase, emailSendingRepository } = createUseCase({
      emailTemplateRenderer: new FakeEmailTemplateRenderer({
        subject: "Código de ingreso",
        html: "<p>Usá este código:</p>",
        text: "Usá este código:",
      }),
    });

    await useCase.execute({ email: "ana@example.com" });

    const message = emailSendingRepository.messages[0]!;
    expect(message.subject).toBe("Código de ingreso 041283");
    expect(message.body).toBe("<html><body><p>Usá este código:</p> 041283</body></html>");
  });

  test("la fila guarda la alternativa en texto plano", async () => {
    const { useCase, emailSendingRepository } = createUseCase();

    await useCase.execute({ email: "ana@example.com" });

    expect(emailSendingRepository.messages[0]!.text).toBe("Código: 041283");
  });

  test("la fila lleva el kind y la prioridad de su política", async () => {
    const { useCase, emailSendingRepository } = createUseCase();

    await useCase.execute({ email: "ana@example.com" });

    const message = emailSendingRepository.messages[0]!;
    expect(message.kind).toBe("otp");
    expect(message.priority).toBe(emailKindPolicy("otp").priority);
    expect(message.from).toBe("auth@crmhome.app");
  });

  test("el HTML renderizado con markup se persiste en body", async () => {
    const { useCase, emailSendingRepository } = createUseCase();

    await useCase.execute({ email: "ana@example.com" });

    const message = emailSendingRepository.messages[0]!;
    expect(message.body).toContain("<html>");
    expect(message.body).toContain("041283");
  });

  test("el login y el email se escriben en la misma transacción", async () => {
    const { useCase, loginRepository, emailSendingRepository, transactionManager } =
      createUseCase();

    await useCase.execute({ email: "ana@example.com" });

    expect(transactionManager.commits).toBe(1);
    expect(loginRepository.trxTokens).toHaveLength(1);
    expect(emailSendingRepository.trxTokens).toHaveLength(1);
    expect(loginRepository.trxTokens[0]).toBeDefined();
    expect(loginRepository.trxTokens[0]).toBe(emailSendingRepository.trxTokens[0]);
  });

  test("si el insert del email falla, no queda el login", async () => {
    const emailSendingRepository = new InMemoryEmailSendingRepository();
    emailSendingRepository.failOnCreate = true;
    const { useCase, loginRepository } = createUseCase({ emailSendingRepository });

    await expect(useCase.execute({ email: "ana@example.com" })).rejects.toThrow();

    expect(loginRepository.logins).toHaveLength(0);
    expect(emailSendingRepository.messages).toHaveLength(0);
  });

  test("la solicitud no espera al envío", async () => {
    const { useCase, emailDispatchTrigger } = createUseCase();

    const result = await useCase.execute({ email: "ana@example.com" });

    expect(result).toEqual({ ok: true });
    expect(emailDispatchTrigger.calls).toBe(1);
  });

  test("el disparo del envío ocurre después del commit", async () => {
    const events: string[] = [];
    const { useCase } = createUseCase({ events });

    await useCase.execute({ email: "ana@example.com" });

    expect(events).toEqual(["commit", "dispatch"]);
  });

  test("sin disparador la solicitud solo encola", async () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const transactionManager = new FakeTransactionManager();
    const loginRepository = new InMemoryLoginRepository(transactionManager);
    const emailSendingRepository =
      new InMemoryEmailSendingRepository(transactionManager);
    const idGenerator = new FakeIdGenerator();
    const enqueueEmail = new EnqueueEmail({
      clock: new FixedClock(now),
      idGenerator,
      emailSendingRepository,
      emailTemplateRenderer: new FakeEmailTemplateRenderer({
        subject: "Tu código de acceso",
        html: "<p>Código:</p>",
        text: "Código:",
      }),
      policyFor: emailKindPolicy,
    });
    const useCase = new RequestOtp({
      clock: new FixedClock(now),
      idGenerator,
      otpGenerator: new FakeOtpGenerator(),
      enqueueEmail,
      loginRepository,
      transactionManager,
    });

    const result = await useCase.execute({ email: "ana@example.com" });

    expect(result).toEqual({ ok: true });
    expect(emailSendingRepository.messages).toHaveLength(1);
  });
});
