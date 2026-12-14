import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createAppFetch } from "./composition-root";
import { cleanupAuthTables } from "../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../infrastructure/kysely/test-db";
import {
  describeIntegration,
  openTestDatabase,
} from "../infrastructure/kysely/test-db.helper";

/**
 * The transport of the eleven namespaces that T2b moved to the oRPC server.
 *
 * What this suite proves:
 *
 * 1. Every namespace is served by the oRPC SERVER, not by the dispatch
 *    table that was retired. The discriminator is the method: a GET to a
 *    procedure that only accepts POST answers **405** (the
 *    `StrictGetMethodPlugin` of oRPC) and not 404 (the dispatch table knew
 *    no methods, only paths). The 405 shows from the outside that the
 *    request went through oRPC.
 * 2. The wire did not move: the paths, the `{json: ...}` envelope and the
 *    `{defined, code, status, message}` error are the ones of before (S3).
 * 3. The three endpoints that stay OUTSIDE the contract (`types-for-form`,
 *    `categories-by-type` and `health`) still answer with their own wire
 *    (plain JSON array / plain JSON), not with the oRPC envelope.
 */

// It resolves and validates the URL when the file is imported: if it is
// missing or points at the development database, the file fails at once (it
// does not skip silently).
const databaseUrl = resolveTestDatabaseUrl();

/** Fixed OTP: the real generator is random and the test cannot guess it. */
const fixedOtpGenerator = {
  generate(): string {
    return "041283";
  },
};

/** Body of the oRPC envelope: the client sends `{ json: input }`. */
function rpcBody(input: unknown): string {
  return JSON.stringify({ json: input });
}

interface OrpcEnvelope<T> {
  json: T;
}

describeIntegration("oRPC server: the eleven migrated namespaces (integration)", () => {
  let handler: ReturnType<typeof createAppFetch>;
  let sessionCookie = "";

  /** POST to the ORPC router with the `{json: input}` envelope and the session. */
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

  // 1. The discriminator of the transport.
  //
  // A GET to a POST-only procedure: oRPC answers 405 METHOD_NOT_SUPPORTED,
  // while the dispatch table answered 404 (it knew no methods). The 405 is
  // the proof, from the outside, that the namespace is served by the oRPC
  // server.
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

  // 2. The wire did not move.

  test("without session, a migrated namespace answers 401 UNAUTHORIZED", async () => {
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

  test("an x-user-id header without session does not open the door", async () => {
    // The `userId` comes from the session cookie, never from a header: a
    // caller without a cookie cannot ask for the data of another user by
    // sending `x-user-id`.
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

  test("an unknown path still answers 404 in plain text", async () => {
    const response = await post("/rpc/tasks/noExiste", {});

    expect(response.status).toBe(404);
    // Texto plano, no un envelope oRPC (`{ defined, code, status, message }`).
    expect(await response.text()).toBe("Not Found");
  });

  test("the timer lives under `/rpc/time/*` and `/rpc/timers/*` is gone", async () => {
    // S4: one word, one meaning. The namespace of the timer was renamed
    // from `timers` to `time`; the old path has to be dead, and in plain
    // text like any unknown path.
    const nuevo = await post("/rpc/time/current", {});
    expect(nuevo.status).not.toBe(404);

    const viejo = await post("/rpc/timers/current", {});
    expect(viejo.status).toBe(404);
    // Plain text, not an oRPC envelope. The `content-type` is not asserted:
    // on the real server it is `text/plain;charset=UTF-8`, but the test
    // adapter does not expose it.
    const cuerpo = await viejo.text();
    expect(cuerpo).toBe("Not Found");
    expect(cuerpo.startsWith("{")).toBe(false);
  });

  test("the recurring rules are served under `/rpc/schedules/*`", async () => {
    // The other side of the rename: `schedules` never moved on the wire,
    // and `/schedules` as a web route stays free for them.
    const response = await post("/rpc/schedules/list", {});

    expect(response.status).not.toBe(404);
  });

  test("a domain error keeps the envelope of the API", async () => {
    // `tasks.get` of a task that does not exist gives TASK_NOT_FOUND 404.
    // The code is declared in the map of errors of the contract, so the
    // error reaches the client as `defined: true`.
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

  test("an invalid input answers 400 VALIDATION_ERROR", async () => {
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

  test("the success envelope is still { json: ... }", async () => {
    const response = await post("/rpc/config/listCurrencies", {});

    expect(response.status).toBe(200);
    const body = (await response.json()) as OrpcEnvelope<
      { id: string; name: string }[]
    >;
    expect(Array.isArray(body.json)).toBe(true);
  });

  // 3. The endpoints outside the contract.

  test("tasks/categories-by-type still returns a plain JSON array", async () => {
    // It is not an oRPC procedure: its wire is a plain array (not the
    // `{json: ...}` envelope) because the frontend consumes it with a raw
    // `fetch`.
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

  test("health still returns plain JSON (not the oRPC envelope)", async () => {
    const response = await handler(
      new Request("http://localhost/rpc/health", { method: "POST" }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    // Health is not an oRPC procedure: it does not come wrapped in
    // `{json: ...}`.
    expect(body).not.toHaveProperty("json");
  });
});
