import type { Clock } from "../../domain/ports/clock";
import type { EmailDispatchTrigger } from "../../domain/ports/email-dispatch";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { LoginRepository } from "../../domain/ports/login-repository";
import type { OtpGenerator } from "../../domain/ports/otp-generator";
import type { TransactionManager } from "../../domain/ports/transaction-manager";
import type { EnqueueEmail } from "../email/enqueue-email";
import {
  OTP_TTL_MS,
  RATE_LIMIT_MAX_ATTEMPTS,
  RATE_LIMIT_WINDOW_MS,
} from "./constants";
import { RateLimitedError } from "./errors";

export interface RequestOtpInput {
  email: string;
}

export interface RequestOtpOutput {
  ok: true;
}

export interface RequestOtpDependencies {
  clock: Clock;
  idGenerator: IdGenerator;
  otpGenerator: OtpGenerator;
  loginRepository: LoginRepository;
  /**
   * Encola el email del kind `otp`. El encolado genérico vive en la
   * aplicación: agregar un kind no cambia este caso de uso.
   */
  enqueueEmail: EnqueueEmail;
  transactionManager: TransactionManager;
  /**
   * Pide el envío del email encolado. Opcional para que el caso de uso se
   * pueda probar sin un drenaje.
   */
  emailDispatchTrigger?: EmailDispatchTrigger;
}

export class RequestOtp {
  constructor(private readonly deps: RequestOtpDependencies) {}

  async execute(input: RequestOtpInput): Promise<RequestOtpOutput> {
    const email = input.email.trim().toLowerCase();
    const now = this.deps.clock.now();

    const recentCount = await this.deps.loginRepository.countRecentByEmail(
      email,
      new Date(now.getTime() - RATE_LIMIT_WINDOW_MS),
    );
    if (recentCount >= RATE_LIMIT_MAX_ATTEMPTS) {
      throw new RateLimitedError();
    }

    const id = this.deps.idGenerator.generate();
    const code = this.deps.otpGenerator.generate();

    // Un solo commit: o quedan el login y el email encolado, o no queda
    // ninguno. El login va primero por la FK de `email_sending`.
    await this.deps.transactionManager.run(async (trx) => {
      await this.deps.loginRepository.create(
        {
          id,
          email,
          code,
          expiresAt: new Date(now.getTime() + OTP_TTL_MS),
          attempts: 0,
          createdAt: now,
        },
        trx,
      );

      await this.deps.enqueueEmail.execute(
        {
          kind: "otp",
          payload: { code },
          to: email,
          loginId: id,
        },
        trx,
      );
    });

    // El disparo va después del commit: si el insert falló, la fila no
    // existe y no hay nada que enviar.
    this.deps.emailDispatchTrigger?.request();

    return { ok: true };
  }
}
