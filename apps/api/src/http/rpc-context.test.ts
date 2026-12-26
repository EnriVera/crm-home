import { describe, expect, test } from "bun:test";
import {
  createRpcContext,
  extractCookiesFromH3Event,
  extractHeadersFromH3Event,
} from "./rpc-context";

/**
 * El contexto oRPC de la API (`rpc-context.ts`).
 *
 * Antes este módulo era el *bridge* entre el protocolo oRPC y los handlers
 * `H3Event`: con la tabla de dispatch jubilada (T2b) los handlers hybrids
 * y su normalización desaparecieron. Lo que queda es el CONTEXTO oRPC: lo
 * que el request trae y lo que la response lleva.
 */

describe("extractHeadersFromH3Event", () => {
  test("lowercases keys y solo toma del event.req.headers", () => {
    const req = new Request("http://x/", {
      headers: { Cookie: "crm_session=abc", "X-Trace-Id": "42" },
    });
    const headers = extractHeadersFromH3Event({ req } as never);

    expect(headers["cookie"]).toBe("crm_session=abc");
    expect(headers["x-trace-id"]).toBe("42");
    expect(Object.keys(headers).every((k) => k === k.toLowerCase())).toBe(true);
  });

  test("event sin req.headers devuelve objeto vacío", () => {
    const headers = extractHeadersFromH3Event({} as never);
    expect(headers).toEqual({});
  });
});

describe("extractCookiesFromH3Event", () => {
  test("parsea cookie header a objeto", () => {
    const req = new Request("http://x/", {
      headers: { cookie: "crm_session=abc; other=def" },
    });
    const cookies = extractCookiesFromH3Event({ req } as never);

    expect(cookies).toEqual({ crm_session: "abc", other: "def" });
  });

  test("cookie inexistente → {}", () => {
    const req = new Request("http://x/");
    const cookies = extractCookiesFromH3Event({ req } as never);

    expect(cookies).toEqual({});
  });

  test("par cookie sin '=' se ignora silenciosamente", () => {
    const req = new Request("http://x/", {
      headers: { cookie: "valid=1; broken; also=ok" },
    });
    const cookies = extractCookiesFromH3Event({ req } as never);

    expect(cookies).toEqual({ valid: "1", also: "ok" });
  });
});

describe("createRpcContext", () => {
  function makeEvent(cookie?: string) {
    return {
      req: new Request("http://x/", {
        headers: cookie ? { cookie } : {},
      }),
    };
  }

  test("lleva los headers y las cookies del request", () => {
    const context = createRpcContext(
      makeEvent("crm_session=abc") as never,
      async () => "u1",
    );

    expect(context.cookies).toEqual({ crm_session: "abc" });
    expect(context.reqHeaders["cookie"]).toBe("crm_session=abc");
  });

  test("los headers de respuesta arrancan vacíos (el Set-Cookie viaja por ahí)", () => {
    const context = createRpcContext(makeEvent() as never, async () => null);

    expect(context.resHeaders).toBeInstanceOf(Headers);
    expect(context.resHeaders.get("set-cookie")).toBeNull();
  });

  test("resolveUserId es lazy: sin llamada no se resuelve la sesión", async () => {
    let calls = 0;
    const context = createRpcContext(makeEvent() as never, async () => {
      calls += 1;
      return "u1";
    });

    expect(calls).toBe(0);
  });

  test("resolveUserId se memoiza: una request no pega a la base dos veces", async () => {
    let calls = 0;
    const context = createRpcContext(makeEvent() as never, async () => {
      calls += 1;
      return "u1";
    });

    expect(await context.resolveUserId()).toBe("u1");
    expect(await context.resolveUserId()).toBe("u1");
    expect(calls).toBe(1);
  });
});
