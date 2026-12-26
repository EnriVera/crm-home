import { render } from "@octanejs/email";
import TasksEmail from "./templates/tasks-email.tsrx";
import type { RenderedEmail } from "./rendered-email";

export { default as TasksEmail } from "./templates/tasks-email.tsrx";

export const TASKS_EMAIL_SUBJECT = "Tus tareas";

export interface TasksEmailPayload {
  taskTitle: string;
  projectName?: string;
  dueDate?: string;
  note?: string;
}

export function getTasksEmailText(payload: TasksEmailPayload): string {
  const lines = [TASKS_EMAIL_SUBJECT, `Tarea: ${payload.taskTitle}`];
  if (payload.projectName) lines.push(`Proyecto: ${payload.projectName}`);
  if (payload.dueDate) lines.push(`Vence: ${payload.dueDate}`);
  if (payload.note) lines.push(payload.note);
  return lines.join("\n");
}

export async function renderTasksEmail(
  payload: TasksEmailPayload,
): Promise<RenderedEmail> {
  const html = await render(TasksEmail, payload);
  return {
    subject: TASKS_EMAIL_SUBJECT,
    html,
    text: getTasksEmailText(payload),
  };
}
