import type { EmailSender } from "../../domain/ports/email-sender";
import { createConsoleEmailSender } from "./console-email-sender";
import { parseSmtpUrl } from "./parse-smtp-url";
import { createSesEmailSender } from "./ses-email-sender";
import { createSmtpEmailSender } from "./smtp-email-sender";

/**
 * Variables de entorno relevantes para el selector. Acepta tanto la URL
 * consolidada (`SMTP_URL`) como las variables discretas tradicionales; en este
 * change solo se usa `SMTP_URL` (las discretas quedan como espacio futuro).
 */
export interface EmailSenderEnv {
  SMTP_URL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  /** La identidad verificada de SES: su presencia elige el adapter de SES. */
  SES_FROM_EMAIL?: string;
  /** La región de SES. */
  AWS_REGION?: string;
  /** El configuration set de SES, si el proyecto tiene uno. */
  SES_CONFIGURATION_SET?: string;
}

/**
 * `EmailSender` enriquecido con un discriminador `kind` para que callers
 * (tests, métricas, debugging) puedan saber qué adapter está activo sin
 * importar la implementación concreta.
 */
export interface TaggedEmailSender extends EmailSender {
  readonly kind: "ses" | "smtp" | "console";
}

const DEFAULT_FROM_FALLBACK = "auth@crmhome.app";

/**
 * La región por defecto de SES. La región no es una decisión de este
 * proyecto (S8): se puede cambiar por env sin tocar el código.
 */
const DEFAULT_SES_REGION = "us-east-1";

/**
 * Selector por env. Política:
 * - `SES_FROM_EMAIL` con valor no vacío (tras trim) → adapter SES (producción).
 * - `SMTP_URL` con valor no vacío → adapter SMTP (desarrollo, Mailpit).
 * - En cualquier otro caso → adapter consola.
 */
export function createEmailSender(env: EmailSenderEnv): TaggedEmailSender {
  const sesFrom = env.SES_FROM_EMAIL?.trim();

  if (sesFrom) {
    const sender = createSesEmailSender({
      config: {
        region: env.AWS_REGION?.trim() || DEFAULT_SES_REGION,
        from: sesFrom,
        configurationSet: env.SES_CONFIGURATION_SET?.trim() || undefined,
      },
    });
    return Object.assign(sender, { kind: "ses" as const });
  }

  const url = env.SMTP_URL?.trim();

  if (url) {
    const config = parseSmtpUrl(url);
    const sender = createSmtpEmailSender({
      config,
      fromFallback: DEFAULT_FROM_FALLBACK,
    });
    return Object.assign(sender, { kind: "smtp" as const });
  }

  const sender = createConsoleEmailSender();
  return Object.assign(sender, { kind: "console" as const });
}
