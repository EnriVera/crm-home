import { renderOtpEmail, type OtpEmailPayload } from "./otp-email";
import { renderTasksEmail, type TasksEmailPayload } from "./tasks-email";
import type { RenderedEmail } from "./rendered-email";

/**
 * El payload de cada kind. La plantilla decide qué necesita; el registro
 * dice qué hay (S5).
 */
export interface EmailPayloads {
  otp: OtpEmailPayload;
  tasks: TasksEmailPayload;
}

export type EmailKind = keyof EmailPayloads;

/** Un renderizador puro: del payload al email, sin enviar nada. */
export type EmailRenderer<K extends EmailKind> = (
  payload: EmailPayloads[K],
) => Promise<RenderedEmail>;

export type EmailTemplateRegistry = {
  [K in EmailKind]: EmailRenderer<K>;
};

/**
 * El registro de plantillas, una por kind. Agregar un kind es agregar una
 * entrada acá: la cola, el worker y el transporte no cambian.
 */
export const emailTemplates: EmailTemplateRegistry = {
  otp: renderOtpEmail,
  tasks: renderTasksEmail,
};
