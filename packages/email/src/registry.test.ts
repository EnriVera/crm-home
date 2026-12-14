import { describe, expect, test } from "bun:test";
import { emailTemplates } from "@crm/email";

describe("el registro de plantillas", () => {
  test("tiene una plantilla por kind", () => {
    expect(Object.keys(emailTemplates).sort()).toEqual(["otp", "tasks"]);
  });

  test("la plantilla de login renderiza desde su payload", async () => {
    const rendered = await emailTemplates.otp({ code: "041283" });

    expect(rendered.subject).toBe("Tu código de acceso");
    expect(rendered.html).toContain("041283");
    expect(rendered.text).toContain("041283");
  });

  test("la plantilla de tareas renderiza desde su payload", async () => {
    const rendered = await emailTemplates.tasks({
      taskTitle: "Cerrar el balance",
      projectName: "Administración",
      dueDate: "2026-01-31",
    });

    expect(rendered.subject).toBe("Tus tareas");
    expect(rendered.html).toContain("Cerrar el balance");
    expect(rendered.html).toContain("Administración");
    expect(rendered.html).toContain("2026-01-31");
    expect(rendered.text).toContain("Cerrar el balance");
  });

  test("cada kind registrado tiene un renderizador puro", async () => {
    const rendered = [
      await emailTemplates.otp({ code: "041283" }),
      await emailTemplates.tasks({ taskTitle: "Cerrar el balance" }),
    ];

    for (const email of rendered) {
      expect(email.subject.length).toBeGreaterThan(0);
      expect(email.html.length).toBeGreaterThan(0);
      expect(email.text.length).toBeGreaterThan(0);
    }
  });
});
