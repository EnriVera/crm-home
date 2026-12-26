import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createAppFetch } from "./composition-root";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../infrastructure/kysely/test-db";
import { describeIntegration, openTestDatabase } from "../infrastructure/kysely/test-db.helper";

/**
 * The transport of the `auth` context over the oRPC server.
 *
 * What this suite proves (and why it matters):
 *
 * 1. The six procedures of auth answer on the same path, with the same
 *    input and the same output as before the oRPC server existed
 *    (S3: the transport changes, the wire contract does not).
 * 2. `auth.session` is served with GET. oRPC rejects with 405 the GETs to
 *    procedures that do not declare `method: "GET"`, so the contract has
 *    to declare it, otherwise the session guard of the frontend never
 *    lifts.
 * 3. The login sends the session cookie in the `Set-Cookie` header. It is
 *    the easiest thing to break in silence: without the cookie everything
 *    stays green until a human tries to log in.
 * 4. A path that does not exist answers 404 in plain text, not an oRPC
 *    envelope.
 * 5. The namespaces that did not move to the oRPC server yet (T2b) still
 *    answer through the dispatch table: both paths live together.
 */

// The code that generates the OTP in the tests: the same one the suite of
// auth uses (`apps/api/src/http/auth.integration.test.ts`).
const OTP_CODE = "041283";

const databaseUrl = resolveTestDatabaseUrl();

const fixedOtpGenerator = {
  generate(): string {
    return OTP_CODE;
  },
};

/** Body of the oRPC envelope: the client sends `{ json: input }`. */
function rpcBody(input: unknown): string {
  return JSON.stringify({ json: input });
}

interface SessionCookie {
  readonly header: string;
  readonly token: string;
}

/** Takes the `crm_session` cookie out of the `Set-Cookie` header of the response. */
function readSessionCookie(response: Response): SessionCookie {
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = /crm_session=([^;]*)/.exec(setCookie);
  if (!match) {
    throw new Error(`la respuesta no vino con cookie de sesión: ${setCookie}`);
  }
  return { header: `crm_session=${match[1]}`, token: match[1] ?? "" };
}

describeIntegration("oRPC server: auth context (integration)", () => {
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

  /** Full login: it asks for the OTP, verifies it and returns the cookie. */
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

  test("requestOtp answers 200 with { json: { ok: true } }", async () => {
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

  test("verifyOtp answers 200 with { json: { verdict } }", async () => {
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

  test("session answers 200 with the user of the cookie", async () => {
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

  test("session with GET answers 200 (not 405)", async () => {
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

  test("session without cookie answers 401", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/auth/session", {
        method: "GET",
      }),
    );

    expect(response.status).toBe(401);
  });

  test("logout answers 200 and expires the cookie", async () => {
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

  test("updateTheme answers 200 with the user", async () => {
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

  test("updateProfile answers 200 with the edited profile", async () => {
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

  test("the login sends the session cookie in Set-Cookie", async () => {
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

  test("an unknown path answers 404 in plain text", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/auth/noExiste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: rpcBody({}),
      }),
    );

    expect(response.status).toBe(404);
    // Plain text, not an oRPC envelope (`{ defined, code, status, message }`).
    expect(await response.text()).toBe("Not Found");
  });

  test("an invalid input answers 400 with the error envelope of the API", async () => {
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

  test("an auth path is served by the oRPC server, not by the dispatch table", async () => {
    // `auth.logout` is a POST procedure: the oRPC server answers 405
    // (the `StrictGetMethodPlugin` refuses the GET), while the dispatch
    // table, which knows no method, answered 404.
    const response = await handler(
      new Request("http://localhost/rpc/auth/logout", {
        method: "GET",
      }),
    );

    expect(response.status).toBe(405);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("METHOD_NOT_SUPPORTED");
  });

  test("the legacy namespaces still answer through the dispatch table", async () => {
    // `tasks.list` is not in the oRPC server yet: the manual dispatch
    // serves it, and it refuses the request without session with a 401.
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
