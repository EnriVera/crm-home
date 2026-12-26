export {
  getOtpEmailText,
  OTP_EMAIL_SUBJECT,
  OtpEmail,
  renderOtp,
  renderOtpEmail,
  type OtpEmailPayload,
  type RenderedOtpEmail,
} from "./otp-email";
export {
  getTasksEmailText,
  renderTasksEmail,
  TASKS_EMAIL_SUBJECT,
  TasksEmail,
  type TasksEmailPayload,
} from "./tasks-email";
export {
  emailTemplates,
  type EmailKind,
  type EmailPayloads,
  type EmailRenderer,
  type EmailTemplateRegistry,
} from "./registry";
export type { RenderedEmail } from "./rendered-email";
