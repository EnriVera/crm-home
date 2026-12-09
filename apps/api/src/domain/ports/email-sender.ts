export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  body: string;
  html?: string;
  text?: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
  /**
   * Libera los recursos del adapter (p. ej. las conexiones SMTP agrupadas).
   *
   * Opcional a propósito: un adapter sin recursos externos (consola) no
   * necesita implementarlo, y los callers usan `sender.close?.()`.
   */
  close?(): Promise<void>;
}
