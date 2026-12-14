export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Un kind sin plantilla registrada.
 *
 * Fallar es la única respuesta honesta: mandar el email de otro kind (o
 * uno vacío) es peor que no mandar nada (S5).
 */
export class UnknownEmailKindError extends Error {
  readonly kind: string;

  constructor(kind: string) {
    super(`No hay plantilla de email para el kind "${kind}".`);
    this.name = "UnknownEmailKindError";
    this.kind = kind;
  }
}

/**
 * El renderizador de plantillas: elige la plantilla por kind y devuelve el
 * email. No lo manda (S5): mandar es del worker y del transporte.
 */
export interface EmailTemplateRenderer {
  /**
   * Renderiza la plantilla del `kind` con su payload.
   *
   * @throws {UnknownEmailKindError} si el kind no tiene plantilla.
   */
  render(kind: string, payload: unknown): Promise<RenderedEmail>;
}
