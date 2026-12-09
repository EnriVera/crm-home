import { emailTemplates, type EmailTemplateRegistry } from "@crm/email";
import {
  UnknownEmailKindError,
  type EmailTemplateRenderer,
  type RenderedEmail,
} from "../../domain/ports/email-template-renderer";

export interface OctaneEmailTemplateRendererDeps {
  /** El registro de plantillas. Por defecto, el de `@crm/email`. */
  templates?: EmailTemplateRegistry;
}

/**
 * El adapter que arma el registro de plantillas de `@crm/email` y resuelve
 * el kind. Agregar un kind es agregar su plantilla al registro: ni la cola,
 * ni el worker, ni el transporte cambian (S5).
 */
export class OctaneEmailTemplateRenderer implements EmailTemplateRenderer {
  private readonly templates: EmailTemplateRegistry;

  constructor(deps: OctaneEmailTemplateRendererDeps = {}) {
    this.templates = deps.templates ?? emailTemplates;
  }

  async render(kind: string, payload: unknown): Promise<RenderedEmail> {
    const renderer = Object.hasOwn(this.templates, kind)
      ? (
          this.templates as Record<
            string,
            (payload: unknown) => Promise<RenderedEmail>
          >
        )[kind]
      : undefined;

    if (!renderer) {
      throw new UnknownEmailKindError(kind);
    }

    return renderer(payload);
  }
}
