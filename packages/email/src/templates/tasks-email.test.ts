import { describe, expect, test } from "bun:test";
import { renderTasksEmail, TASKS_EMAIL_SUBJECT } from "@crm/email";

describe("TasksEmail", () => {
  test("renderiza la tarea, el proyecto y el vencimiento", async () => {
    const { html } = await renderTasksEmail({
      taskTitle: "Cerrar el balance",
      projectName: "Administración",
      dueDate: "2026-01-31",
    });

    expect(html).toContain(TASKS_EMAIL_SUBJECT);
    expect(html).toContain("Cerrar el balance");
    expect(html).toContain("Administración");
    expect(html).toContain("2026-01-31");
  });

  test("el texto plano lleva la tarea y el proyecto", async () => {
    const { text } = await renderTasksEmail({
      taskTitle: "Cerrar el balance",
      projectName: "Administración",
    });

    expect(text).toContain("Cerrar el balance");
    expect(text).toContain("Administración");
  });

  test("sin proyecto ni vencimiento la plantilla no inventa datos", async () => {
    const { html, text } = await renderTasksEmail({ taskTitle: "Cerrar el balance" });

    expect(html).toContain("Cerrar el balance");
    expect(html).not.toContain("Proyecto:");
    expect(html).not.toContain("Vence:");
    expect(text).not.toContain("Proyecto:");
    expect(text).not.toContain("Vence:");
  });
});
