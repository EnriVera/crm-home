import { describe, expect, test } from "bun:test";
import { UnknownEmailKindError } from "../../domain/ports/email-template-renderer";
import { EMAIL_KIND_POLICIES, emailKindPolicy } from "./email-kind-policy";

describe("la política de los kinds", () => {
  test("cada kind tiene prioridad, intentos y remitente", () => {
    for (const policy of Object.values(EMAIL_KIND_POLICIES)) {
      expect(typeof policy.priority).toBe("number");
      expect(typeof policy.maxAttempts).toBe("number");
      expect(typeof policy.from).toBe("string");
      expect(policy.from.length).toBeGreaterThan(0);
    }
  });

  test("login conserva el remitente y la prioridad de hoy", () => {
    const policy = emailKindPolicy("otp");

    expect(policy.from).toBe("auth@crmhome.app");
    expect(policy.priority).toBe(100);
  });

  test("tareas espera detrás de login", () => {
    const policy = emailKindPolicy("tasks");

    expect(policy.priority).toBeGreaterThan(emailKindPolicy("otp").priority);
  });

  test("un kind sin política falla en vez de devolver un default", () => {
    expect(() => emailKindPolicy("facturacion")).toThrow(UnknownEmailKindError);
  });

  test("un kind heredado del prototipo no cuenta como política", () => {
    expect(() => emailKindPolicy("toString")).toThrow(UnknownEmailKindError);
  });
});
