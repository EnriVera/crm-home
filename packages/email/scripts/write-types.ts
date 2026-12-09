import { writeFileSync } from "node:fs";

const dts = `export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}
export type RenderedOtpEmail = RenderedEmail;
export declare const OtpEmail: (props: { code?: string }) => any;
export declare const OTP_EMAIL_SUBJECT = "Tu código de acceso";
export interface OtpEmailPayload {
  code: string;
}
export declare function getOtpEmailText(code: string): string;
export declare function renderOtpEmail(payload: OtpEmailPayload): Promise<RenderedEmail>;
export declare function renderOtp(code: string): Promise<RenderedEmail>;
export declare const TasksEmail: (props: { taskTitle: string; projectName?: string; dueDate?: string; note?: string }) => any;
export declare const TASKS_EMAIL_SUBJECT = "Tus tareas";
export interface TasksEmailPayload {
  taskTitle: string;
  projectName?: string;
  dueDate?: string;
  note?: string;
}
export declare function getTasksEmailText(payload: TasksEmailPayload): string;
export declare function renderTasksEmail(payload: TasksEmailPayload): Promise<RenderedEmail>;
export interface EmailPayloads {
  otp: OtpEmailPayload;
  tasks: TasksEmailPayload;
}
export type EmailKind = keyof EmailPayloads;
export type EmailRenderer<K extends EmailKind> = (payload: EmailPayloads[K]) => Promise<RenderedEmail>;
export type EmailTemplateRegistry = {
  [K in EmailKind]: EmailRenderer<K>;
};
export declare const emailTemplates: EmailTemplateRegistry;
`;

writeFileSync("dist/index.d.ts", dts);
console.log("dist/index.d.ts written");
