import type { EmailKindPolicy } from "../../domain/ports/email-kind-policy";
import { UnknownEmailKindError } from "../../domain/ports/email-template-renderer";

/**
 * La política de cada kind: la prioridad con la que se reclama su fila, su
 * presupuesto de intentos y el remitente (S6).
 *
 * El tipo lo declara el dominio (`domain/ports/email-kind-policy.ts`), que es
 * el que consumen las dos capas; la tabla, que es configuración de la
 * infraestructura, vive acá.
 *
 * `login` conserva los valores de hoy: la fila de un código de acceso sale
 * de `auth@crmhome.app` y se reclama con la prioridad por defecto. Las
 * tareas esperan detrás.
 *
 * El presupuesto de intentos es el que el worker aplica a la fila; la fila
 * todavía no lo lleva (no hay columna para él), así que hoy el worker usa
 * su tope global.
 */
export const EMAIL_KIND_POLICIES: Readonly<Record<string, EmailKindPolicy>> = {
  otp: { priority: 100, maxAttempts: 5, from: "auth@crmhome.app" },
  tasks: { priority: 200, maxAttempts: 3, from: "tasks@crmhome.app" },
};

/**
 * La política de un kind. Un kind sin política falla: mandar con la
 * política de otro sería mandar el email equivocado.
 */
export function emailKindPolicy(kind: string): EmailKindPolicy {
  const policy = Object.hasOwn(EMAIL_KIND_POLICIES, kind)
    ? EMAIL_KIND_POLICIES[kind]
    : undefined;

  if (!policy) {
    throw new UnknownEmailKindError(kind);
  }

  return policy;
}
