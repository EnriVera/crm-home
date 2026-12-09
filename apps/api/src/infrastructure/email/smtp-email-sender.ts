import nodemailer from "nodemailer";
import type { SendMailOptions } from "nodemailer";
import type {
  EmailMessage,
  EmailSender,
} from "../../domain/ports/email-sender";
import { EmailSendError } from "./email-send-error";
import type { SmtpConfig } from "./parse-smtp-url";

/**
 * Minimal surface that the SMTP adapter relies on from a nodemailer transporter.
 * Defining it as a structural type lets us inject fakes in tests without pulling
 * in the full nodemailer type machinery.
 */
export interface SmtpTransporter {
  sendMail(payload: Record<string, unknown>): Promise<unknown>;
  verify(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Fábrica del transporter. En producción construye el transporter de nodemailer;
 * en tests permite contar cuántas veces se construye uno (S2: uno por proceso).
 */
export type SmtpTransporterFactory = (config?: SmtpConfig) => SmtpTransporter;

export interface CreateSmtpEmailSenderDeps {
  /**
   * Inyectado para tests. En producción se construye vía `nodemailer.createTransport`.
   */
  transporter?: SmtpTransporter;
  /**
   * Fábrica alternativa para construir el transporter (tests, observabilidad).
   * Si no se inyecta, se usa la fábrica por defecto de nodemailer.
   */
  transporterFactory?: SmtpTransporterFactory;
  /**
   * Configuración SMTP parseada (resultado de `parseSmtpUrl`). Se usa para
   * construir el transporter por defecto cuando `transporter` no se inyecta.
   */
  config?: SmtpConfig;
  /**
   * Remitente por defecto cuando `EmailMessage.from` está vacío.
   */
  fromFallback: string;
}

/**
 * `EmailSender` con cierre obligatorio: el adapter SMTP mantiene un transporter
 * (con pool de conexiones) que debe poder liberarse.
 */
export interface SmtpEmailSender extends EmailSender {
  close(): Promise<void>;
}

/**
 * Códigos de error de red/transporte considerados transitorios. La fuente es la
 * documentación de nodemailer + categorización interna: errores de conexión y DNS
 * son recuperables; los demás (configuración inválida, payload rechazado, etc.)
 * se marcan como permanentes para no atascar la cola.
 */
const RETRYABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "ECONNRESET",
  "EPIPE",
  "EAI_AGAIN",
]);

/**
 * Adapter SMTP sobre nodemailer. Mapea errores del transporte a
 * `EmailSendError { retryable }` para que la task de drenaje decida si deja el
 * mensaje en `pending` (reintento) o lo marca como `failed` (permanente).
 *
 * Contratos observados:
 * - `body` se mantiene para compatibilidad con callers existentes.
 * - Si `html` está presente, se envía como `text/html`.
 * - Si `text` está presente, se añade como alternativa `text/plain` (multipart).
 * - Si no hay `html` ni `text`, se envía `body` como `text/plain`.
 */
export function createSmtpEmailSender(
  deps: CreateSmtpEmailSenderDeps,
): SmtpEmailSender {
  const { transporter, transporterFactory, config, fromFallback } = deps;

  // S2: el transporter se construye UNA sola vez, al crear el sender. Antes se
  // construía dentro de `send()`, así que cada mensaje pagaba un handshake
  // TCP+TLS+AUTH y abría hasta dos sockets que nunca se cerraban.
  const t = resolveTransporter(transporter, transporterFactory, config);

  return {
    async send(message: EmailMessage): Promise<void> {
      const from = message.from?.trim() ? message.from : fromFallback;

      const payload: Record<string, unknown> = {
        from,
        to: message.to,
        subject: message.subject,
        encoding: "utf-8",
      };

      if (message.html) {
        payload.html = message.html;
      }
      if (message.text) {
        payload.text = message.text;
      }
      if (!message.html && !message.text) {
        payload.text = message.body;
      }

      try {
        await t.sendMail(payload);
      } catch (error) {
        throw mapSendError(error);
      }
    },
    /**
     * Cierra el transporter (y su pool de conexiones). Idempotente en la
     * práctica: nodemailer tolera `close()` sobre un pool ya cerrado.
     */
    async close(): Promise<void> {
      await t.close();
    },
  };
}

/**
 * Resuelve el transporter único del sender: el inyectado, o el construido por
 * la fábrica (por defecto, la de nodemailer).
 *
 * Si no hay forma de construirlo, el error se mapea igual que antes para no
 * cambiar el contrato observable: `EmailSendError` no retryable.
 */
function resolveTransporter(
  transporter: SmtpTransporter | undefined,
  transporterFactory: SmtpTransporterFactory | undefined,
  config: SmtpConfig | undefined,
): SmtpTransporter {
  if (transporter) {
    return transporter;
  }

  try {
    return (transporterFactory ?? buildDefaultTransporter)(config);
  } catch (error) {
    throw mapSendError(error);
  }
}

function buildDefaultTransporter(config?: SmtpConfig): SmtpTransporter {
  if (!config) {
    throw new Error(
      "SMTP transporter no inicializado: ni `transporter` ni `config` fueron provistos",
    );
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    pool: true,
    maxConnections: 2,
    maxMessages: 50,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });

  // Se adapta la API de nodemailer a `SmtpTransporter` (su `close()` es
  // síncrono y su `sendMail` espera `Mail.Options`).
  return {
    async sendMail(payload: Record<string, unknown>) {
      return transporter.sendMail(payload as SendMailOptions);
    },
    async verify() {
      return transporter.verify();
    },
    async close() {
      transporter.close();
    },
  };
}

function mapSendError(error: unknown): EmailSendError {
  const err = error as Error & {
    code?: string;
    responseCode?: number;
  };
  const message = err?.message ?? "Unknown SMTP error";
  const code = err?.code;
  const responseCode = err?.responseCode;

  let retryable = false;
  if (code && RETRYABLE_ERROR_CODES.has(code)) {
    retryable = true;
  } else if (typeof responseCode === "number") {
    // 4xx = transitorio (rate-limit del servidor, mailbox locked, etc.).
    // 5xx = permanente (destino desconocido, autenticación fallida, etc.).
    retryable = responseCode >= 400 && responseCode < 500;
  }

  return new EmailSendError(`SMTP send failed: ${message}`, retryable, error);
}
