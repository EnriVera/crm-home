import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createAppFetch } from "./composition-root";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../infrastructure/kysely/test-db";
import { describeIntegration, openTestDatabase } from "../infrastructure/kysely/test-db.helper";

/**
 * Transporte del contexto `auth` sobre el servidor oRPC.
 *
 * Lo que prueba esta suite (y por qué importa):
 *
 * 1. Las seis procedures de auth responden en el mismo path, con el mismo
 *    input y el mismo output que antes de que existiera el servidor oRPC
 *    (S3: el transporte cambia, el contrato de wire no).
 * 2. `auth.session` se sirve por GET. oRPC rechaza con 405 los GET a
 *    procedures que no declaran `method: "GET"`, así que el contract tiene
 *    que declararlo — si no, el guard de sesión del frontend nunca levanta.
 * 3. El login manda la cookie de sesión en el header `Set-Cookie`. Es lo
 *    que más fácil se rompe en silencio: si la cookie no viaja, todo queda
 *    verde hasta que un humano intenta loguearse.
 * 4. Un path que no existe responde 404 en texto plano, no un envelope
 *    oRPC.
 * 5. Los namespaces que todavía no se movieron al servidor oRPC (T2b)
 *    siguen respondiendo por la tabla de dispatch: los dos caminos
 *    conviven.
 */

// El código que genera el OTP en los tests: el mismo que usa la suite de
// auth (`apps/api/src/http/auth.integration.test.ts`).
const OTP_CODE = "041283";

const databaseUrl = resolveTestDatabaseUrl();

const fixedOtpGenerator = {
  generate(): string {
    return OTP_CODE;
  },
};

/** Body del envelope oRPC: el cliente manda `{ json: input }`. */
function rpcBody(input: unknown): string {
  return JSON.stringify({ json: input });
}

interface SessionCookie {
  readonly header: string;
  readonly token: string;
}

/** Saca la cookie `crm_session` del header `Set-Cookie` de la respuesta. */
function readSessionCookie(response: Response): SessionCookie {
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = /crm_session=([^;]*)/.exec(setCookie);
  if (!match) {
    throw new Error(`la respuesta no vino con cookie de sesión: ${setCookie}`);
  }
  return { header: `crm_session=${match[1]}`, token: match[1] ?? "" };
}

describeIntegration("servidor oRPC: contexto auth (integration)", () => {
  let handler: ReturnType<typeof createAppFetch>;

  beforeAll(() => {
    handler = createAppFetch(
      {
        DATABASE_URL: databaseUrl,
        SESSION_COOKIE_SECURE: "false",
      },
      { otpGenerator: fixedOtpGenerator },
    );
  });

  afterAll(async () => {
    const db = await openTestDatabase();
    await cleanupAuthTables(db);
    await db.destroy();
  });

  /** Login completo: pide el OTP, lo verifica y devuelve la cookie. */
  async function login(email: string): Promise<SessionCookie> {
    const otpResponse = await handler(
      new Request("http://localhost/rpc/auth/requestOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email }),
      }),
    );
    expect(otpResponse.status).toBe(200);

    const verifyResponse = await handler(
      new Request("http://localhost/rpc/auth/verifyOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email, code: OTP_CODE }),
      }),
    );
    expect(verifyResponse.status).toBe(200);

    return readSessionCookie(verifyResponse);
  }

  test("requestOtp responde 200 con { json: { ok: true } }", async () => {
    const email = `orpc-request-${Date.now()}@example.com`;
    const response = await handler(
      new Request("http://localhost/rpc/auth/requestOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { json: { ok: boolean } };
    expect(body.json.ok).toBe(true);
  });

  test("verifyOtp responde 200 con { json: { verdict } }", async () => {
    const email = `orpc-verify-${Date.now()}@example.com`;

    const otpResponse = await handler(
      new Request("http://localhost/rpc/auth/requestOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email }),
      }),
    );
    expect(otpResponse.status).toBe(200);

    const response = await handler(
      new Request("http://localhost/rpc/auth/verifyOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email, code: OTP_CODE }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { json: { verdict: string } };
    expect(body.json.verdict).toBe("valid");
  });

  test("session responde 200 con el usuario de la cookie", async () => {
    const email = `orpc-session-${Date.now()}@example.com`;
    const cookie = await login(email);

    const response = await handler(
      new Request("http://localhost/rpc/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie.header },
        body: rpcBody(undefined),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      json: { user: { email: string; id: string } };
    };
    expect(body.json.user.email).toBe(email);
    expect(typeof body.json.user.id).toBe("string");
  });

  test("session por GET responde 200 (no 405)", async () => {
    const email = `orpc-session-get-${Date.now()}@example.com`;
    const cookie = await login(email);

    const response = await handler(
      new Request("http://localhost/rpc/auth/session", {
        method: "GET",
        headers: { Cookie: cookie.header },
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      json: { user: { email: string } };
    };
    expect(body.json.user.email).toBe(email);
  });

  test("session sin cookie responde 401", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/auth/session", {
        method: "GET",
      }),
    );

    expect(response.status).toBe(401);
  });

  test("logout responde 200 y expira la cookie", async () => {
    const email = `orpc-logout-${Date.now()}@example.com`;
    const cookie = await login(email);

    const response = await handler(
      new Request("http://localhost/rpc/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie.header },
        body: rpcBody(undefined),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { json: { ok: boolean } };
    expect(body.json.ok).toBe(true);

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("crm_session=");
    expect(setCookie).toContain("Max-Age=0");
  });

  test("updateTheme responde 200 con el usuario", async () => {
    const email = `orpc-theme-${Date.now()}@example.com`;
    const cookie = await login(email);

    const response = await handler(
      new Request("http://localhost/rpc/auth/updateTheme", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie.header },
        body: rpcBody({ setting: "dark" }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      json: { user: { email: string; userTheme: string } };
    };
    expect(body.json.user.email).toBe(email);
    expect(body.json.user.userTheme).toBe("dark");
  });

  test("updateProfile responde 200 con el perfil editado", async () => {
    const email = `orpc-profile-${Date.now()}@example.com`;
    const cookie = await login(email);

    const response = await handler(
      new Request("http://localhost/rpc/auth/updateProfile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie.header },
        body: rpcBody({ name: "Enrique", studio: "Estudio Norte" }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      json: { email: string; name: string; studio: string | null };
    };
    expect(body.json.email).toBe(email);
    expect(body.json.name).toBe("Enrique");
    expect(body.json.studio).toBe("Estudio Norte");
  });

  test("el login manda la cookie de sesión en Set-Cookie", async () => {
    const email = `orpc-cookie-${Date.now()}@example.com`;

    const otpResponse = await handler(
      new Request("http://localhost/rpc/auth/requestOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email }),
      }),
    );
    expect(otpResponse.status).toBe(200);

    const response = await handler(
      new Request("http://localhost/rpc/auth/verifyOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email, code: OTP_CODE }),
      }),
    );

    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("crm_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toMatch(/Max-Age=2592000/);
  });

  test("un path desconocido responde 404 en texto plano", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/auth/noExiste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({}),
      }),
    );

    expect(response.status).toBe(404);
    // Texto plano, no un envelope oRPC (`{ defined, code, status, message }`).
    expect(await response.text()).toBe("Not Found");
  });

  test("un input inválido responde 400 con el envelope de error de la API", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/auth/requestOtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({ email: "no-es-un-email" }),
      }),
    );

    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      defined: boolean;
      code: string;
      status: number;
      message: string;
    };
    expect(body.defined).toBe(true);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.status).toBe(400);
    expect(typeof body.message).toBe("string");
  });

  test("un path de auth lo sirve el servidor oRPC, no la tabla de dispatch", async () => {
    // `auth.logout` es una procedure POST: el servidor oRPC responde 405
    // (el `StrictGetMethodPlugin` rechaza el GET), mientras que la tabla de
    // dispatch —que no conoce el método— contestaba 404.
    const response = await handler(
      new Request("http://localhost/rpc/auth/logout", {
        method: "GET",
      }),
    );

    expect(response.status).toBe(405);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("METHOD_NOT_SUPPORTED");
  });

  test("los namespaces legacy siguen respondiendo por la tabla de dispatch", async () => {
    // `tasks.list` todavía no está en el servidor oRPC: lo sirve el
    // dispatch manual, que rechaza el request sin sesión con un 401.
    const response = await handler(
      new Request("http://localhost/rpc/tasks/list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({}),
      }),
    );

    expect(response.status).toBe(401);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("UNAUTHORIZED");
  });
});
