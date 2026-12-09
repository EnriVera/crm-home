import { describe, expect, test } from "bun:test";
import {
  BadRequestException,
  InternalServiceErrorException,
  MailFromDomainNotVerifiedException,
  MessageRejected,
  NotFoundException,
  SendEmailCommand,
  TooManyRequestsException,
} from "@aws-sdk/client-sesv2";
import type { EmailMessage } from "../../domain/ports/email-sender";
import { EmailSendError } from "./email-send-error";
import { createSesEmailSender, type SesClientLike } from "./ses-email-sender";

/**
 * El adapter de SES (S4 de `odd/tasks/email-queue-ses.md`).
 *
 * Lo que importa del contrato: el `MessageId` que devuelve SES vuelve como
 * referencia del proveedor (la fila la guarda y el evento de entrega la
 * busca) y el error del proveedor se traduce a retryable o permanente, que
 * es lo que decide si la fila vuelve a la cola o se da por perdida.
 *
 * Ningún test habla con AWS: el cliente se inyecta.
 */

const MESSAGE: EmailMessage = {
  from: "no-reply@crmhome.app",
  to: "user@example.com",
  subject: "Tu código de acceso",
  body: "<p>041283</p>",
  html: "<p>041283</p>",
  text: "041283",
};

function makeSender(
  outcome: { MessageId?: string } | Error,
  config: { region?: string; from?: string; configurationSet?: string } = {},
) {
  const commands: SendEmailCommand[] = [];
  const client: SesClientLike = {
    async send(command: SendEmailCommand) {
      commands.push(command);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
  const sender = createSesEmailSender({
    config: {
      region: config.region ?? "us-east-1",
      from: config.from ?? "no-reply@crmhome.app",
      configurationSet: config.configurationSet,
    },
    client,
  });
  return { sender, commands };
}

describe("createSesEmailSender", () => {
  test("devuelve el MessageId de SES como referencia del proveedor", async () => {
    const { sender } = makeSender({ MessageId: "0100018-ses-message" });

    const result = await sender.send(MESSAGE);

    expect(result).toEqual({ providerRef: "0100018-ses-message" });
  });

  test("manda el remitente, el destino, el asunto y el cuerpo", async () => {
    const { sender, commands } = makeSender({ MessageId: "ref-1" });

    await sender.send(MESSAGE);

    expect(commands).toHaveLength(1);
    const input = commands[0]!.input;
    expect(input.FromEmailAddress).toBe("no-reply@crmhome.app");
    expect(input.Destination).toEqual({ ToAddresses: ["user@example.com"] });
    expect(input.Content?.Simple?.Subject?.Data).toBe("Tu código de acceso");
    expect(input.Content?.Simple?.Body?.Html?.Data).toBe("<p>041283</p>");
    expect(input.Content?.Simple?.Body?.Text?.Data).toBe("041283");
  });

  test("usa el remitente configurado cuando el mensaje no trae uno", async () => {
    const { sender, commands } = makeSender(
      { MessageId: "ref-1" },
      { from: "fallback@crmhome.app" },
    );

    await sender.send({ ...MESSAGE, from: "  " });

    expect(commands[0]!.input.FromEmailAddress).toBe("fallback@crmhome.app");
  });

  test("pasa el ConfigurationSetName cuando está configurado", async () => {
    const { sender, commands } = makeSender(
      { MessageId: "ref-1" },
      { configurationSet: "crm-home" },
    );

    await sender.send(MESSAGE);

    expect(commands[0]!.input.ConfigurationSetName).toBe("crm-home");
  });

  test("omite el ConfigurationSetName cuando no está configurado", async () => {
    const { sender, commands } = makeSender({ MessageId: "ref-1" });

    await sender.send(MESSAGE);

    expect(commands[0]!.input.ConfigurationSetName).toBeUndefined();
  });

  test("manda el body como texto plano cuando no hay html", async () => {
    const { sender, commands } = makeSender({ MessageId: "ref-1" });

    await sender.send({ ...MESSAGE, html: undefined, text: undefined });

    expect(commands[0]!.input.Content?.Simple?.Body?.Text?.Data).toBe(
      "<p>041283</p>",
    );
  });
});

describe("el error de SES se traduce a retryable o permanente", () => {
  const cases: Array<[string, Error, boolean]> = [
    [
      "el throttling se reintenta",
      new TooManyRequestsException({
        message: "Maximum sending rate exceeded",
        $metadata: { httpStatusCode: 429 },
      }),
      true,
    ],
    [
      "un 5xx se reintenta",
      new InternalServiceErrorException({
        message: "Service unavailable",
        $metadata: { httpStatusCode: 503 },
      }),
      true,
    ],
    [
      "un error de red se reintenta",
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
      true,
    ],
    [
      "un 429 con nombre desconocido se reintenta",
      Object.assign(new Error("too many requests"), {
        name: "ThrottlingError",
        $metadata: { httpStatusCode: 429 },
      }),
      true,
    ],
    [
      "un 408 con nombre desconocido se reintenta",
      Object.assign(new Error("request timeout"), {
        name: "RequestFailed",
        $metadata: { httpStatusCode: 408 },
      }),
      true,
    ],
    [
      "un 400 con nombre desconocido es permanente",
      Object.assign(new Error("bad request"), {
        name: "WhateverError",
        $metadata: { httpStatusCode: 400 },
      }),
      false,
    ],
    [
      "un timeout se reintenta",
      Object.assign(new Error("Request aborted due to timeout"), {
        name: "TimeoutError",
      }),
      true,
    ],
    [
      "un mensaje rechazado es permanente",
      new MessageRejected({
        message: "The message was rejected",
        $metadata: { httpStatusCode: 400 },
      }),
      false,
    ],
    [
      "una dirección suprimida es permanente",
      new MessageRejected({
        message: "Address is on the account suppression list",
        $metadata: { httpStatusCode: 400 },
      }),
      false,
    ],
    [
      "unos parámetros inválidos son permanentes",
      new BadRequestException({
        message: "Invalid parameter",
        $metadata: { httpStatusCode: 400 },
      }),
      false,
    ],
    [
      "una identidad sin verificar es permanente",
      new NotFoundException({
        message: "Email address is not verified",
        $metadata: { httpStatusCode: 404 },
      }),
      false,
    ],
    [
      "un dominio sin verificar es permanente",
      new MailFromDomainNotVerifiedException({
        message: "Email domain is not verified",
        $metadata: { httpStatusCode: 400 },
      }),
      false,
    ],
    [
      "un error desconocido no se reintenta",
      new Error("algo raro"),
      false,
    ],
  ];

  for (const [name, error, retryable] of cases) {
    test(name, async () => {
      const { sender } = makeSender(error);

      const thrown = await sender.send(MESSAGE).catch((caught: unknown) => caught);

      expect(thrown).toBeInstanceOf(EmailSendError);
      expect((thrown as EmailSendError).retryable).toBe(retryable);
    });
  }
});
