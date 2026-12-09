import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createAppFetch } from "./composition-root";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../infrastructure/kysely/test-db";
import {
  describeIntegration,
  openTestDatabase,
} from "../infrastructure/kysely/test-db.helper";

/**
 * Transporte de los once namespaces que T2b movió al servidor oRPC.
 *
 * Lo que prueba esta suite:
 *
 * 1. Cada namespace lo sirve el SERVIDOR oRPC, no la tabla de dispatch que
 *    se jubiló. El discriminador es el método: un GET a una procedure que
 *    sólo acepta POST responde **405** (el `StrictGetMethodPlugin` de oRPC)
 *    y no 404 (la tabla de dispatch no conocía métodos — sólo paths). Con
 *    el 405 se ve, desde afuera, que la request pasó por oRPC.
 * 2. El wire no se movió: los paths, el envelope `{json: …}` y el error
 *    `{defined, code, status, message}` son los de antes (S3).
 * 3. Los tres endpoints que quedan FUERA del contract (`types-for-form`,
 *    `categories-by-type` y `health`) siguen respondiendo con su wire
 *    propio (array JSON pelado / JSON plano), no con el envelope oRPC.
 */

// Resuelve y valida la URL al importar el archivo: si falta o apunta a la
// base de desarrollo, el archivo falla de inmediato (no se saltea en silencio).
const databaseUrl = resolveTestDatabaseUrl();

/** OTP fijo: el generador real es aleatorio y el test no puede adivinarlo. */
const fixedOtpGenerator = {
  generate(): string {
    return "041283";
  },
};

/** Body del envelope oRPC: el cliente manda `{ json: input }`. */
function rpcBody(input: unknown): string {
  return JSON.stringify({ json: input });
}

interface OrpcEnvelope<T> {
  json: T;
}

describeIntegration("servidor oRPC: los once namespaces migrados (integration)", () => {
  let handler: ReturnType<typeof createAppFetch>;
  let sessionCookie = "";

  /** POST al router ORPC con el envelope `{json: input}` y la sesión. */
  function post(path: string, body: unknown, cookie = sessionCookie) {
    return handler(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: rpcBody(body),
      }),
    );
  }

  beforeAll(async () => {
    handler = createAppFetch(
      { DATABASE_URL: databaseUrl, SESSION_COOKIE_SECURE: "false" },
      { otpGenerator: fixedOtpGenerator },
    );

    const email = `orpc-namespaces-${Date.now()}@example.com`;
    await post("/rpc/auth/requestOtp", { email }, "");
    const verifyRes = await post(
      "/rpc/auth/verifyOtp",
      { email, code: "041283" },
      "",
    );
    expect(verifyRes.status).toBe(200);
    const setCookie = verifyRes.headers.get("Set-Cookie") ?? "";
    const match = /crm_session=([^;]+)/.exec(setCookie);
    expect(match).toBeDefined();
    sessionCookie = `crm_session=${match![1]}`;
  });

  afterAll(async () => {
    const db = await openTestDatabase();
    await cleanupAuthTables(db);
    await db.destroy();
  });

  // ─── 1. El discriminador del transporte ─────────────────────────────────
  //
  // Un GET a una procedure POST-only: oRPC contesta 405 METHOD_NOT_SUPPORTED;
  // la tabla de dispatch contestaba 404 (no conocía métodos). Que Contesten
  // 405 es la prueba, desde afuera, de que el namespace lo sirve el
  // servidor oRPC.
  const namespaces: ReadonlyArray<readonly [string, string]> = [
    ["tasks", "/rpc/tasks/list"],
    ["clients", "/rpc/clients/list"],
    ["incomes", "/rpc/incomes/list"],
    ["expenses", "/rpc/expenses/list"],
    ["accounts", "/rpc/accounts/list"],
    ["transfers", "/rpc/transfers/list"],
    ["schedules", "/rpc/schedules/list"],
    ["config", "/rpc/config/listApps"],
    ["types", "/rpc/types/list"],
    ["categories", "/rpc/categories/list"],
    ["time", "/rpc/time/current"],
  ];

  for (const [namespace, path] of namespaces) {
    test(`el namespace ${namespace} lo sirve el servidor oRPC (405, no 404)`, async () => {
      const response = await handler(
        new Request(`http://localhost${path}`, { method: "GET" }),
      );

      expect(response.status).toBe(405);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("METHOD_NOT_SUPPORTED");
    });
  }

  // ─── 2. El wire no se movió ────────────────────────────────────────────

  test("sin sesión, un namespace migrado responde 401 UNAUTHORIZED", async () => {
    const response = await post("/rpc/tasks/list", {}, "");

    expect(response.status).toBe(401);
    const body = (await response.json()) as {
      defined: boolean;
      code: string;
      status: number;
    };
    expect(body.defined).toBe(true);
    expect(body.code).toBe("UNAUTHORIZED");
    expect(body.status).toBe(401);
  });

  test("un header x-user-id sin sesión no abre la puerta", async () => {
    // El `userId` sale de la cookie de sesión, nunca de un header: un
    // caller sin cookie no puede pedir los datos de otro usuario mandando
    // `x-user-id`.
    const response = await handler(
      new Request("http://localhost/rpc/tasks/list", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-user-id": "11111111-1111-4111-8111-111111111111",
        },
        body: rpcBody({}),
      }),
    );

    expect(response.status).toBe(401);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("UNAUTHORIZED");
  });

  test("un path desconocido sigue respondiendo 404 en texto plano", async () => {
    const response = await post("/rpc/tasks/noExiste", {});

    expect(response.status).toBe(404);
    // Texto plano, no un envelope oRPC (`{ defined, code, status, message }`).
    expect(await response.text()).toBe("Not Found");
  });

  test("el timer vive bajo `/rpc/time/*` y `/rpc/timers/*` ya no existe", async () => {
    // S4: una palabra, un significado. El namespace del timer se renombró de
    // `timers` a `time`; el path viejo tiene que estar muerto, y en texto
    // plano como cualquier path desconocido.
    const nuevo = await post("/rpc/time/current", {});
    expect(nuevo.status).not.toBe(404);

    const viejo = await post("/rpc/timers/current", {});
    expect(viejo.status).toBe(404);
    // Texto plano, no un envelope oRPC. El `content-type` no se afirma: en el
    // servidor real es `text/plain;charset=UTF-8`, pero el adaptador de test
    // no lo reexpone.
    const cuerpo = await viejo.text();
    expect(cuerpo).toBe("Not Found");
    expect(cuerpo.startsWith("{")).toBe(false);
  });

  test("las reglas recurrentes se sirven bajo `/rpc/schedules/*`", async () => {
    // El otro lado del renombre: `schedules` nunca se movió en el cable, y
    // `/schedules` como ruta web queda libre para ellas.
    const response = await post("/rpc/schedules/list", {});

    expect(response.status).not.toBe(404);
  });

  test("un error de dominio conserva el envelope de la API", async () => {
    // `tasks.get` de una task que no existe → TASK_NOT_FOUND 404. El code
    // está declarado en el mapa de errores del contract, así que el error
    // llega al cliente como `defined: true`.
    const response = await post("/rpc/tasks/get", {
      task_id: "01943f20-7c73-7d20-9471-0e4b5f0d3aff",
    });

    expect(response.status).toBe(404);
    const body = (await response.json()) as {
      defined: boolean;
      code: string;
      status: number;
      message: string;
    };
    expect(body.defined).toBe(true);
    expect(body.code).toBe("TASK_NOT_FOUND");
    expect(body.status).toBe(404);
    expect(typeof body.message).toBe("string");
  });

  test("un input inválido responde 400 VALIDATION_ERROR", async () => {
    const response = await post("/rpc/categories/update", {
      cate_id: "no-soy-un-uuid",
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      defined: boolean;
      code: string;
      status: number;
    };
    expect(body.defined).toBe(true);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.status).toBe(400);
  });

  test("el envelope de éxito sigue siendo { json: … }", async () => {
    const response = await post("/rpc/config/listCurrencies", {});

    expect(response.status).toBe(200);
    const body = (await response.json()) as OrpcEnvelope<
      { id: string; name: string }[]
    >;
    expect(Array.isArray(body.json)).toBe(true);
  });

  // ─── 3. Los endpoints fuera del contract ───────────────────────────────

  test("tasks/categories-by-type sigue devolviendo un array JSON pelado", async () => {
    // No es una procedure oRPC: su wire es un array pelado (no el envelope
    // `{json: …}`) porque el frontend lo consume con un `fetch` crudo.
    const response = await handler(
      new Request(
        "http://localhost/rpc/tasks/categories-by-type?type_id=01943f20-7c73-7d20-9471-0e4b5f0d3a21",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
          },
          body: "{}",
        },
      ),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as unknown;
    expect(Array.isArray(body)).toBe(true);
  });

  test("health sigue devolviendo JSON plano (no el envelope oRPC)", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/health", { method: "POST" }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    // Health no es una procedure oRPC: no viene envuelto en `{json: …}`.
    expect(body).not.toHaveProperty("json");
  });
});
