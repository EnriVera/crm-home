import { render } from "@octanejs/email";
import OtpEmail from "./templates/otp-email.tsrx";
import type { RenderedEmail } from "./rendered-email";

export { default as OtpEmail } from "./templates/otp-email.tsrx";

export const OTP_EMAIL_SUBJECT = "Tu código de acceso";

export interface OtpEmailPayload {
  code: string;
}

export function getOtpEmailText(code: string): string {
  return [
    `Tu código de acceso es ${code}.`,
    "Este código expira en 10 minutos.",
    "Si no lo solicitaste, ignorá este mensaje.",
  ].join("\n");
}

export async function renderOtpEmail(
  payload: OtpEmailPayload,
): Promise<RenderedEmail> {
  const html = await render(OtpEmail, { code: payload.code });
  return {
    subject: OTP_EMAIL_SUBJECT,
    html,
    text: getOtpEmailText(payload.code),
  };
}

export async function renderOtp(code: string): Promise<RenderedEmail> {
  return renderOtpEmail({ code });
}

export type RenderedOtpEmail = RenderedEmail;
