import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import {
  SendEmailCommand,
  SESv2Client,
  type SendEmailCommandInput,
} from "@aws-sdk/client-sesv2";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import type {
  EmailMessage,
  EmailSender,
  EmailSendResult,
} from "../../domain/ports/email-sender";
import { EmailSendError } from "./email-send-error";

/**
 * El cliente de SES, reducido a lo que el sender usa: así los tests pueden
 * inyectar un doble y no hablar con AWS.
 */
export interface SesClientLike {
  send(command: SendEmailCommand): Promise<{ MessageId?: string }>;
  destroy?(): void;
}

export interface SesClientOptions {
  /** Endpoint de SES alternativo (tests: un servidor TLS local). */
  endpoint?: string;
  /** CA en la que se confía para el certificado del endpoint (tests). */
  ca?: string;
}

export interface SesEmailSenderConfig {
  region: string;
  /** La identidad verificada desde la que sale el correo. */
  from: string;
  /** El configuration set de SES, si hay uno configurado. */
  configurationSet?: string;
}

export interface CreateSesEmailSenderDeps {
  config: SesEmailSenderConfig;
  /** Cliente ya construido (tests). */
  client?: SesClientLike;
  /** Fábrica del cliente (tests). */
  clientFactory?: (config: SesEmailSenderConfig) => SesClientLike;
  /** Cuánto se espera a que se abra la conexión. */
  connectionTimeoutMs?: number;
  /** Cuánto se espera a la respuesta de SES. */
  requestTimeoutMs?: number;
}

export interface SesEmailSender extends EmailSender {
  close(): Promise<void>;
}

export const DEFAULT_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

/**
 * Los errores de SES que NO se reintentan: el mensaje está mal, la
 * identidad no está verificada o la dirección está suprimida. Reintentarlos
 * solo gasta cuota.
 */
const PERMANENT_ERROR_NAMES: ReadonlySet<string> = new Set([
  "MessageRejected",
  "BadRequestException",
  "ValidationException",
  "NotFoundException",
  "MailFromDomainNotVerifiedException",
  "SendingPausedException",
  "AccountSendingPausedException",
  "AccountSuspendedException",
  "ConfigurationSetDoesNotExistException",
  "ConfigurationSetSendingPausedException",
]);

/** Los errores que sí se reintentan: throttling, 5xx y red. */
const RETRYABLE_ERROR_NAMES: ReadonlySet<string> = new Set([
  "TooManyRequestsException",
  "LimitExceededException",
  "InternalServiceErrorException",
  "ServiceUnavailableException",
  "TimeoutError",
  "RequestTimeout",
  "NetworkingError",
]);

/** Códigos de red que se recuperan con otro intento. */
const RETRYABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPROTO",
  "UND_ERR_SOCKET",
]);

/**
 * Adapter de SES v2 (S4 de `odd/tasks/email-queue-ses.md`).
 *
 * Un cliente por proceso, con keep-alive y timeouts explícitos: cada mensaje
 * paga una sola conexión TLS y ninguna se queda colgada.
 *
 * El `MessageId` que devuelve SES vuelve como `providerRef`: la fila lo
 * guarda y el evento de entrega lo busca por esa referencia.
 */
export function createSesEmailSender(
  deps: CreateSesEmailSenderDeps,
): SesEmailSender {
  const { config } = deps;
  const client =
    deps.client ??
    (deps.clientFactory ?? createSesClient)(config, {
      connectionTimeoutMs:
        deps.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
      requestTimeoutMs: deps.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    });

  return {
    async send(message: EmailMessage): Promise<EmailSendResult> {
      const from = message.from?.trim() ? message.from : config.from;
      const input: SendEmailCommandInput = {
        FromEmailAddress: from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject },
            Body: bodyOf(message),
          },
        },
        ...(config.configurationSet
          ? { ConfigurationSetName: config.configurationSet }
          : {}),
      };

      try {
        const response = await client.send(new SendEmailCommand(input));
        return { providerRef: response.MessageId };
      } catch (error) {
        throw mapSendError(error);
      }
    },
    /** Cierra el cliente: suelta los sockets del keep-alive. */
    async close(): Promise<void> {
      client.destroy?.();
    },
  };
}

/**
 * El cuerpo del mensaje: SES necesita al menos una de las dos formas. El
 * `text` solo se manda si el mensaje lo trae.
 */
function bodyOf(message: EmailMessage): {
  Text?: { Data: string };
  Html?: { Data: string };
} {
  if (message.html) {
    return {
      Html: { Data: message.html },
      ...(message.text ? { Text: { Data: message.text } } : {}),
    };
  }
  return { Text: { Data: message.text ?? message.body } };
}

/**
 * El handler HTTP del cliente de SES: keep-alive para no pagar un handshake
 * por mensaje, y timeouts del handler (no del socket) para que un email
 * colgado no bloquee la fila.
 *
 * Cada protocolo lleva su agente: `https.request` rechaza un agente de
 * `node:http` con `Protocol "https:" not supported. Expected "http:"`.
 */
function createSesRequestHandler(
  timeouts: { connectionTimeoutMs: number; requestTimeoutMs: number },
  options: SesClientOptions = {},
): NodeHttpHandler {
  return new NodeHttpHandler({
    httpAgent: new HttpAgent({ keepAlive: true, maxSockets: 10 }),
    httpsAgent: new HttpsAgent({
      keepAlive: true,
      maxSockets: 10,
      ...(options.ca ? { ca: options.ca } : {}),
    }),
    connectionTimeout: timeouts.connectionTimeoutMs,
    requestTimeout: timeouts.requestTimeoutMs,
  });
}

/**
 * El cliente real de SES: uno por proceso, con el handler compartido.
 */
export function createSesClient(
  config: SesEmailSenderConfig,
  timeouts: { connectionTimeoutMs: number; requestTimeoutMs: number },
  options: SesClientOptions = {},
): SesClientLike {
  return new SESv2Client({
    region: config.region,
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    requestHandler: createSesRequestHandler(timeouts, options),
  });
}

/**
 * Códigos HTTP que se reintentan aunque el nombre del error no sea
 * conocido: un 429 o un 408 no son un rechazo del mensaje, son una señal
 * de que hay que esperar y volver a probar.
 */
const RETRYABLE_STATUS_CODES: ReadonlySet<number> = new Set([408, 429]);

/**
 * Traduce el error de SES a `EmailSendError { retryable }`, que es lo que
 * decide si la fila vuelve a la cola o se da por perdida. Lo que no se
 * reconoce se trata como permanente: reintentar a ciegas quema cuota.
 */
function mapSendError(error: unknown): EmailSendError {
  const err = error as {
    name?: string;
    message?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
    $retryable?: { throttling?: boolean };
  };
  const name = err?.name ?? "";
  const code = err?.code ?? "";
  const status = err?.$metadata?.httpStatusCode;

  let retryable: boolean;
  if (PERMANENT_ERROR_NAMES.has(name)) {
    retryable = false;
  } else if (RETRYABLE_ERROR_NAMES.has(name)) {
    retryable = true;
  } else if (err?.$retryable?.throttling === true) {
    retryable = true;
  } else if (typeof status === "number") {
    retryable = status >= 500 || RETRYABLE_STATUS_CODES.has(status);
  } else {
    retryable = RETRYABLE_ERROR_CODES.has(code);
  }

  const message = err?.message ?? "Unknown SES error";
  return new EmailSendError(`SES send failed: ${message}`, retryable, error);
}
