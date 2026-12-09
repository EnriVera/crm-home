import type { Clock } from "../../domain/ports/clock";
import type { EmailKindPolicy } from "../../domain/ports/email-kind-policy";
import type { EmailTemplateRenderer } from "../../domain/ports/email-template-renderer";
import type { EmailSendingRepository } from "../../domain/ports/email-sending-repository";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { Transaction } from "../../domain/ports/transaction";

export interface EnqueueEmailInput {
  /** El kind del email: elige la plantilla y la política. */
  kind: string;
  /** El payload de la plantilla del kind. */
  payload: unknown;
  /** A quién se le manda. */
  to: string;
  /**
   * El login al que pertenece la fila: `email_sending.emse_login_id` no
   * puede ser nulo.
   */
  loginId: string;
}

export interface EnqueueEmailDependencies {
  clock: Clock;
  idGenerator: IdGenerator;
  emailSendingRepository: EmailSendingRepository;
  emailTemplateRenderer: EmailTemplateRenderer;
  /** La política del kind. La tabla vive en la infraestructura. */
  policyFor: (kind: string) => EmailKindPolicy;
}

/**
 * Encola un email de cualquier kind.
 *
 * Renderiza la plantilla del kind, le aplica su política (prioridad y
 * remitente) y guarda la fila con asunto, HTML y alternativa en texto
 * plano. Un kind sin plantilla o sin política falla antes de escribir
 * nada (S5, S6).
 */
export class EnqueueEmail {
  constructor(private readonly deps: EnqueueEmailDependencies) {}

  async execute(input: EnqueueEmailInput, trx?: Transaction): Promise<void> {
    const policy = this.deps.policyFor(input.kind);
    const rendered = await this.deps.emailTemplateRenderer.render(
      input.kind,
      input.payload,
    );

    await this.deps.emailSendingRepository.create(
      {
        id: this.deps.idGenerator.generate(),
        from: policy.from,
        to: input.to,
        subject: rendered.subject,
        body: rendered.html,
        text: rendered.text,
        kind: input.kind,
        priority: policy.priority,
        // El presupuesto de intentos viaja con la fila: el worker no sabe
        // qué kind es (S6).
        maxAttempts: policy.maxAttempts,
        loginId: input.loginId,
        status: "pending",
        createdAt: this.deps.clock.now(),
      },
      trx,
    );
  }
}
