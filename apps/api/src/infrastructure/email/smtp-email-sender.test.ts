import { describe, expect, test } from "bun:test";
import { EmailSendError } from "./email-send-error";
import { createSmtpEmailSender } from "./smtp-email-sender";
import type { SmtpTransporter } from "./smtp-email-sender";
import type { SmtpConfig } from "./parse-smtp-url";

/**
 * Tests unitarios de `createSmtpEmailSender`. Usan un `SmtpTransporter` fake
 * inyectado para evitar cualquier contacto con SMTP real. El comportamiento
 * observable es: argumentos de `sendMail` y clasificación de errores en
 * `EmailSendError { retryable }` según el error del transporte.
 */

function makeFakeTransporter(
  overrides: Partial<SmtpTransporter> = {},
): SmtpTransporter & { calls: Array<Record<string, unknown>> } {
  const calls: Array<Record<string, unknown>> = [];
  return {
    calls,
    async sendMail(payload: Record<string, unknown>) {
      calls.push(payload);
      return { messageId: "fake-id" };
    },
    async verify() {
      return true;
    },
    async close() {
      return;
    },
    ...overrides,
  };
}

describe("createSmtpEmailSender", () => {
  test("envía con html cuando el mensaje provee html y text", async () => {
    const transporter = makeFakeTransporter();
    const sender = createSmtpEmailSender({
      transporter,
      fromFallback: "noreply@crmhome.app",
    });

    await sender.send({
      from: "auth@crmhome.app",
      to: "user@example.com",
      subject: "Hola",
      body: "<p>Hola</p>",
      html: "<p>Hola</p>",
      text: "Hola",
    });

    expect(transporter.calls).toHaveLength(1);
    const call = transporter.calls[0]!;
    expect(call.from).toBe("auth@crmhome.app");
    expect(call.to).toBe("user@example.com");
    expect(call.subject).toBe("Hola");
    expect(call.html).toBe("<p>Hola</p>");
    expect(call.text).toBe("Hola");
    // multipart alternative cuando hay text + html
    expect(call.alternatives).toBeUndefined();
  });

  test("usa fromFallback si el mensaje no incluye from", async () => {
    const transporter = makeFakeTransporter();
    const sender = createSmtpEmailSender({
      transporter,
      fromFallback: "fallback@crmhome.app",
    });

    await sender.send({
      from: "",
      to: "user@example.com",
      subject: "S",
      body: "b",
    });

    expect(transporter.calls[0]?.from).toBe("fallback@crmhome.app");
  });

  test("clasifica ECONNREFUSED como retryable", async () => {
    const transporter = makeFakeTransporter({
      async sendMail() {
        const err = new Error("connect ECONNREFUSED 127.0.0.1:1025") as Error & {
          code?: string;
        };
        err.code = "ECONNREFUSED";
        throw err;
      },
    });
    const sender = createSmtpEmailSender({ transporter, fromFallback: "f@x" });

    let caught: unknown;
    try {
      await sender.send({
        from: "a@b",
        to: "c@d",
        subject: "s",
        body: "b",
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(EmailSendError);
    expect((caught as EmailSendError).retryable).toBe(true);
    expect((caught as EmailSendError).message).toContain("ECONNREFUSED");
  });

  test("clasifica ETIMEDOUT como retryable", async () => {
    const transporter = makeFakeTransporter({
      async sendMail() {
        const err = new Error("connect ETIMEDOUT") as Error & { code?: string };
        err.code = "ETIMEDOUT";
        throw err;
      },
    });
    const sender = createSmtpEmailSender({ transporter, fromFallback: "f@x" });

    await expect(
      sender.send({ from: "a", to: "b", subject: "s", body: "b" }),
    ).rejects.toMatchObject({ name: "EmailSendError", retryable: true });
  });

  test("clasifica respuesta SMTP 4xx como retryable", async () => {
    const transporter = makeFakeTransporter({
      async sendMail() {
        const err = new Error(
          "Mail command failed: 451 4.7.1 Try again later",
        ) as Error & { responseCode?: number };
        err.responseCode = 451;
        throw err;
      },
    });
    const sender = createSmtpEmailSender({ transporter, fromFallback: "f@x" });

    await expect(
      sender.send({ from: "a", to: "b", subject: "s", body: "b" }),
    ).rejects.toMatchObject({ name: "EmailSendError", retryable: true });
  });

  test("clasifica respuesta SMTP 5xx como no retryable", async () => {
    const transporter = makeFakeTransporter({
      async sendMail() {
        const err = new Error(
          "Mail command failed: 550 5.7.1 User unknown",
        ) as Error & { responseCode?: number };
        err.responseCode = 550;
        throw err;
      },
    });
    const sender = createSmtpEmailSender({ transporter, fromFallback: "f@x" });

    await expect(
      sender.send({ from: "a", to: "b", subject: "s", body: "b" }),
    ).rejects.toMatchObject({ name: "EmailSendError", retryable: false });
  });

  test("clasifica cualquier error desconocido como no retryable", async () => {
    const transporter = makeFakeTransformer_throw();
    const sender = createSmtpEmailSender({ transporter, fromFallback: "f@x" });

    await expect(
      sender.send({ from: "a", to: "b", subject: "s", body: "b" }),
    ).rejects.toMatchObject({ name: "EmailSendError", retryable: false });
  });

  test("acepta envío multipart cuando html y text están presentes", async () => {
    const transporter = makeFakeTransporter();
    const sender = createSmtpEmailSender({
      transporter,
      fromFallback: "f@x",
    });

    await sender.send({
      from: "a@b",
      to: "c@d",
      subject: "otp",
      body: "<p>Tu código es <strong>041283</strong></p>",
      html: "<p>Tu código es <strong>041283</strong></p>",
      text: "Tu código es 041283",
    });

    const call = transporter.calls[0]!;
    expect(call.html).toBe(
      "<p>Tu código es <strong>041283</strong></p>",
    );
    expect(call.text).toBe("Tu código es 041283");
    expect(call.encoding).toBe("utf-8");
  });

  test("envía solo html cuando text no está presente", async () => {
    const transporter = makeFakeTransporter();
    const sender = createSmtpEmailSender({
      transporter,
      fromFallback: "f@x",
    });

    await sender.send({
      from: "a@b",
      to: "c@d",
      subject: "s",
      body: "<p>x</p>",
      html: "<p>x</p>",
    });

    expect(transporter.calls[0]?.text).toBeUndefined();
  });
});

/**
 * S2 (sin churn de recursos): el sender debe construir su transporter UNA sola
 * vez, al crearse, y reutilizarlo en cada `send()`. Para poder contar las
 * construcciones se inyecta una fábrica de transporter (en producción, la
 * fábrica por defecto es `nodemailer.createTransport`).
 */
describe("ciclo de vida del transporter (S2)", () => {
  const fakeConfig: SmtpConfig = {
    host: "localhost",
    port: 1025,
    secure: false,
  };

  function makeCountingFactory() {
    const built: Array<
      SmtpTransporter & { calls: Array<Record<string, unknown>> }
    > = [];
    let closed = 0;
    return {
      built,
      closedCount: () => closed,
      factory: () => {
        const transporter = makeFakeTransporter({
          async close() {
            closed += 1;
          },
        });
        built.push(transporter);
        return transporter;
      },
    };
  }

  test("construye el transporter una sola vez y lo reutiliza entre varios envíos", async () => {
    const { factory, built } = makeCountingFactory();
    const sender = createSmtpEmailSender({
      transporterFactory: factory,
      config: fakeConfig,
      fromFallback: "f@x",
    });

    // Se construye al crear el sender, no al enviar.
    expect(built).toHaveLength(1);

    await sender.send({ from: "a@b", to: "c@d", subject: "s", body: "b" });
    await sender.send({ from: "a@b", to: "c@d", subject: "s", body: "b" });
    await sender.send({ from: "a@b", to: "c@d", subject: "s", body: "b" });

    expect(built).toHaveLength(1);
    expect(built[0]!.calls).toHaveLength(3);
  });

  test("close() cierra el transporter construido", async () => {
    const { factory, closedCount } = makeCountingFactory();
    const sender = createSmtpEmailSender({
      transporterFactory: factory,
      config: fakeConfig,
      fromFallback: "f@x",
    });

    await sender.close();

    expect(closedCount()).toBe(1);
  });

  test("close() sobre el transporter por defecto no falla", async () => {
    const sender = createSmtpEmailSender({
      config: fakeConfig,
      fromFallback: "f@x",
    });

    await sender.close();
  });

  test("usa el transporter inyectado y lo cierra al cerrar el sender", async () => {
    let closed = 0;
    const transporter = makeFakeTransporter({
      async close() {
        closed += 1;
      },
    });
    const sender = createSmtpEmailSender({
      transporter,
      fromFallback: "f@x",
    });

    await sender.send({ from: "a@b", to: "c@d", subject: "s", body: "b" });
    expect(transporter.calls).toHaveLength(1);

    await sender.close();
    expect(closed).toBe(1);
  });
});

function makeFakeTransformer_throw(): SmtpTransporter {
  return {
    async sendMail() {
      throw new Error("unexpected internal failure");
    },
    async verify() {
      return true;
    },
    async close() {
      return;
    },
  };
}
