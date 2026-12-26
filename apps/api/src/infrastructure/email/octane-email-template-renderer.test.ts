import { describe, expect, test } from "bun:test";
import {
  UnknownEmailKindError,
  type EmailTemplateRenderer,
  type RenderedEmail,
} from "../../domain/ports/email-template-renderer";
import { OctaneEmailTemplateRenderer } from "./octane-email-template-renderer";

describe("OctaneEmailTemplateRenderer", () => {
  test("el kind elige la plantilla", async () => {
    const renderer = new OctaneEmailTemplateRenderer();

    const rendered = await renderer.render("otp", { code: "041283" });

    expect(rendered.subject).toBe("Tu código de acceso");
    expect(rendered.html).toContain("041283");
    expect(rendered.text).toContain("041283");
  });

  test("el render de login conserva el asunto y el cuerpo de hoy", async () => {
    const renderer = new OctaneEmailTemplateRenderer();

    const rendered = await renderer.render("otp", { code: "041283" });

    expect(rendered.subject).toBe("Tu código de acceso");
    expect(rendered.html).toContain("041283");
    expect(rendered.html).toContain("Si no lo solicitaste, ignorá este mensaje.");
    expect(rendered.text).toContain("041283");
  });

  test("la plantilla de tareas renderiza desde su payload", async () => {
    const renderer = new OctaneEmailTemplateRenderer();

    const rendered = await renderer.render("tasks", {
      taskTitle: "Cerrar el balance",
      projectName: "Administración",
    });

    expect(rendered.subject).toBe("Tus tareas");
    expect(rendered.html).toContain("Cerrar el balance");
    expect(rendered.html).toContain("Administración");
    expect(rendered.text).toContain("Cerrar el balance");
  });

  test("un kind sin plantilla falla en vez de renderizar otra cosa", async () => {
    const renderer = new OctaneEmailTemplateRenderer();

    await expect(renderer.render("facturacion", { code: "041283" })).rejects.toThrow(
      UnknownEmailKindError,
    );
  });

  test("un kind heredado del prototipo no cuenta como plantilla", async () => {
    const renderer = new OctaneEmailTemplateRenderer();

    await expect(renderer.render("toString", {})).rejects.toThrow(
      UnknownEmailKindError,
    );
  });

  test("el registro inyectado reemplaza al de @crm/email", async () => {
    const renderer = new OctaneEmailTemplateRenderer({
      templates: {
        otp: async () => ({
          subject: "Asunto de prueba",
          html: "<p>hola</p>",
          text: "hola",
        }),
        tasks: async () => ({
          subject: "Tareas de prueba",
          html: "<p>tarea</p>",
          text: "tarea",
        }),
      },
    });

    const rendered = await renderer.render("otp", { code: "041283" });

    expect(rendered.subject).toBe("Asunto de prueba");
  });
});

describe("el puerto del renderer", () => {
  test("el error de kind desconocido dice qué kind fue", async () => {
    const renderer: EmailTemplateRenderer = new OctaneEmailTemplateRenderer();

    const error = await renderer
      .render("facturacion", {})
      .then(() => undefined)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnknownEmailKindError);
    expect((error as UnknownEmailKindError).kind).toBe("facturacion");
  });

  test("el error de kind desconocido es un Error con mensaje", () => {
    const error = new UnknownEmailKindError("facturacion");

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain("facturacion");
  });

  test("el render devuelve asunto, html y texto", async () => {
    const renderer: EmailTemplateRenderer = new OctaneEmailTemplateRenderer();

    const rendered: RenderedEmail = await renderer.render("otp", {
      code: "041283",
    });

    expect(typeof rendered.subject).toBe("string");
    expect(typeof rendered.html).toBe("string");
    expect(typeof rendered.text).toBe("string");
  });
});
