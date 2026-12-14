export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  body: string;
  html?: string;
  text?: string;
}

/**
 * Lo que devuelve un sender que puede identificar el mensaje en el
 * proveedor (el `MessageId` de SES). La cola lo guarda como referencia de la
 * fila y el evento de entrega la busca por ahí.
 */
export interface EmailSendResult {
  providerRef?: string;
}

export interface EmailSender {
  /**
   * Un sender sin referencia (SMTP, consola) devuelve `void`; uno que la
   * tiene (SES) devuelve el `providerRef` con el que se manda.
   */
  send(message: EmailMessage): Promise<void | EmailSendResult>;
  /**
   * Libera los recursos del adapter (p. ej. las conexiones SMTP agrupadas).
   *
   * Opcional a propósito: un adapter sin recursos externos (consola) no
   * necesita implementarlo, y los callers usan `sender.close?.()`.
   */
  close?(): Promise<void>;
}
