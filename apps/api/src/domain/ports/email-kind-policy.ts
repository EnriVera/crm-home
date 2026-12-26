/**
 * La política de un kind de email: cómo se reclama su fila y de quién sale
 * (S6 de `odd/tasks/email-queue-ses.md`).
 *
 * Vive en el dominio porque la necesitan las dos capas: la aplicación la
 * aplica al encolar y la infraestructura la define en su tabla. Ninguna de
 * las dos depende de la otra.
 */
export interface EmailKindPolicy {
  /** La prioridad del reclamo: más bajo, se reclama antes. */
  priority: number;
  /**
   * Cuántos intentos tiene la fila antes de darla por fallida. Lo aplica el
   * worker, no el encolado.
   */
  maxAttempts: number;
  /** La identidad del remitente. */
  from: string;
}
