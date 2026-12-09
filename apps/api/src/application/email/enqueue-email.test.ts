import { describe, expect, test } from "bun:test";
import { EnqueueEmail } from "./enqueue-email";
import type { EmailKindPolicy } from "../../domain/ports/email-kind-policy";
import type { Clock } from "../../domain/ports/clock";
import type {
  EmailTemplateRenderer,
  RenderedEmail,
} from "../../domain/ports/email-template-renderer";
import type {
  EmailSending,
  EmailSendingRepository,
} from "../../domain/ports/email-sending-repository";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { Transaction } from "../../domain/ports/transaction";

class FixedClock implements Clock {
  constructor(private readonly time: Date) {}
  now(): Date {
    return new Date(this.time);
  }
}

class CountingIdGenerator implements IdGenerator {
  calls = 0;
  generate(): string {
    this.calls += 1;
    return `id-${this.calls}`;
  }
}

/** Renderer de mentira: responde con lo que le pidas. */
class FakeRenderer implements EmailTemplateRenderer {
  readonly calls: Array<{ kind: string; payload: unknown }> = [];

  constructor(private readonly rendered: RenderedEmail) {}

  async render(kind: string, payload: unknown): Promise<RenderedEmail> {
    this.calls.push({ kind, payload });
    return this.rendered;
  }
}

class InMemoryEmailSendingRepository implements EmailSendingRepository {
  readonly messages: EmailSending[] = [];
  readonly trxTokens: Array<Transaction | undefined> = [];

  async create(message: EmailSending, trx?: Transaction): Promise<void> {
    this.trxTokens.push(trx);
    this.messages.push({ ...message });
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

const POLICIES: Record<string, EmailKindPolicy> = {
  otp: { priority: 100, maxAttempts: 5, from: "auth@crmhome.app" },
  tasks: { priority: 200, maxAttempts: 3, from: "tasks@crmhome.app" },
};

function policyFor(kind: string): EmailKindPolicy {
  const policy = POLICIES[kind];
  if (!policy) throw new Error(`sin política para ${kind}`);
  return policy;
}

function createUseCase(overrides: {
  renderer?: FakeRenderer;
  repository?: InMemoryEmailSendingRepository;
  idGenerator?: CountingIdGenerator;
} = {}) {
  const now = new Date("2026-01-15T12:00:00.000Z");
  const renderer =
    overrides.renderer ??
    new FakeRenderer({
      subject: "Tu código de acceso",
      html: "<p>041283</p>",
      text: "Tu código de acceso es 041283.",
    });
  const repository =
    overrides.repository ?? new InMemoryEmailSendingRepository();
  const idGenerator = overrides.idGenerator ?? new CountingIdGenerator();
  return {
    now,
    renderer,
    repository,
    idGenerator,
    useCase: new EnqueueEmail({
      clock: new FixedClock(now),
      idGenerator,
      emailSendingRepository: repository,
      emailTemplateRenderer: renderer,
      policyFor,
    }),
  };
}

describe("EnqueueEmail", () => {
  test("la fila guarda asunto, html y texto", async () => {
    const { useCase, repository } = createUseCase();

    await useCase.execute({
      kind: "otp",
      payload: { code: "041283" },
      to: "ana@example.com",
      loginId: "login-1",
    });

    expect(repository.messages).toHaveLength(1);
    const message = repository.messages[0]!;
    expect(message.subject).toBe("Tu código de acceso");
    expect(message.body).toBe("<p>041283</p>");
    expect(message.text).toBe("Tu código de acceso es 041283.");
  });

  test("la política del kind decide la prioridad y el remitente", async () => {
    const { useCase, repository } = createUseCase();

    await useCase.execute({
      kind: "tasks",
      payload: { taskTitle: "Cerrar el balance" },
      to: "ana@example.com",
      loginId: "login-1",
    });

    const message = repository.messages[0]!;
    expect(message.kind).toBe("tasks");
    expect(message.priority).toBe(200);
    expect(message.from).toBe("tasks@crmhome.app");
  });

  test("la fila guarda el presupuesto de intentos de la política", async () => {
    const { useCase, repository } = createUseCase();

    await useCase.execute({
      kind: "tasks",
      payload: { taskTitle: "Cerrar el balance" },
      to: "ana@example.com",
      loginId: "login-1",
    });

    // El presupuesto viaja con la fila: el worker lee un número y no sabe
    // qué kind es (S6).
    expect(repository.messages[0]?.maxAttempts).toBe(3);
  });

  test("la fila queda pendiente con el kind y la fecha del reloj", async () => {
    const { useCase, repository, now } = createUseCase();

    await useCase.execute({
      kind: "otp",
      payload: { code: "041283" },
      to: "ana@example.com",
      loginId: "login-1",
    });

    const message = repository.messages[0]!;
    expect(message.status).toBe("pending");
    expect(message.kind).toBe("otp");
    expect(message.createdAt).toEqual(now);
    expect(message.to).toBe("ana@example.com");
    expect(message.loginId).toBe("login-1");
  });

  test("el kind viaja al renderer con su payload", async () => {
    const { useCase, renderer } = createUseCase();

    await useCase.execute({
      kind: "otp",
      payload: { code: "041283" },
      to: "ana@example.com",
      loginId: "login-1",
    });

    expect(renderer.calls).toEqual([{ kind: "otp", payload: { code: "041283" } }]);
  });

  test("un kind sin política no encola nada", async () => {
    const { useCase, repository, idGenerator } = createUseCase();

    await expect(
      useCase.execute({
        kind: "facturacion",
        payload: {},
        to: "ana@example.com",
        loginId: "login-1",
      }),
    ).rejects.toThrow();

    expect(repository.messages).toHaveLength(0);
    expect(idGenerator.calls).toBe(0);
  });

  test("un kind sin plantilla no encola nada", async () => {
    const renderer = new FakeRenderer({
      subject: "Tu código de acceso",
      html: "<p>041283</p>",
      text: "Tu código de acceso es 041283.",
    });
    renderer.render = async (kind: string) => {
      throw new Error(`sin plantilla para ${kind}`);
    };
    const { useCase, repository, idGenerator } = createUseCase({ renderer });

    await expect(
      useCase.execute({
        kind: "otp",
        payload: { code: "041283" },
        to: "ana@example.com",
        loginId: "login-1",
      }),
    ).rejects.toThrow();

    expect(repository.messages).toHaveLength(0);
    expect(idGenerator.calls).toBe(0);
  });

  test("la fila se escribe en la transacción que le pasan", async () => {
    const { useCase, repository } = createUseCase();
    const trx = {} as Transaction;

    await useCase.execute(
      {
        kind: "otp",
        payload: { code: "041283" },
        to: "ana@example.com",
        loginId: "login-1",
      },
      trx,
    );

    expect(repository.trxTokens[0]).toBe(trx);
  });
});
