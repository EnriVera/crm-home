import type { H3Event } from "h3";

/**
 * The oRPC context of the API.
 *
 * This module used to be the *bridge* between the oRPC protocol and the
 * `H3Event` handlers: it materialised a hybrid event
 * (`buildH3EventFromBase`), called the handler and normalised its response
 * (`invokeH3HandlerAndParse`). All of that died with the manual dispatch
 * table of `router.ts` (T2b): the twelve namespaces are served by the oRPC
 * server (`rpc-server.ts`), and an oRPC procedure takes its input as an
 * argument, it does not need an `H3Event`.
 *
 * What is left is the context: what the request carries (headers, cookies)
 * and what the response carries (the `Set-Cookie`).
 *
 * The name of the file follows what it does: `rpc-context.ts` (before it was
 * `orpc-bridge.ts`, which no longer bridges anything).
 */
export interface RpcContext {
  /** The headers of the original request (lowercase keys). */
  readonly reqHeaders: Record<string, string>;
  /** The cookies of the original request, parsed (key to value). */
  readonly cookies: Record<string, string>;
  /**
   * The headers of the response. The `Set-Cookie` of the session travels
   * here: a procedure does not return headers, it writes them in the
   * context and the `ResponseHeadersPlugin` merges them into the final
   * response.
   */
  readonly resHeaders: Headers;
  /**
   * The `userId` of the request, resolved from the session cookie.
   *
   * It is lazy on purpose: the procedures of `auth` read the cookie
   * themselves (and they need no lookup in the database), and a request
   * that matches no procedure does not pay for it. The resolution is
   * memoised so a request does not hit the database twice.
   *
   * `null` = there is no session cookie, or the session is not valid.
   */
  resolveUserId(): Promise<string | null>;
}

/**
 * The options that oRPC passes to a procedure: the input already validated
 * by the schema of the contract and the context of the request.
 */
export interface ProcedureOptions<TInput> {
  input: TInput;
  context: RpcContext;
}

/**
 * Builds the oRPC context of a request of h3.
 *
 * `resolveUserId` is the callback that knows how to read the session (the
 * router injects it, and the router holds the `GetSession` use case).
 */
export function createRpcContext(
  event: H3Event,
  resolveUserId: () => Promise<string | null>,
): RpcContext {
  let pendingUserId: Promise<string | null> | undefined;

  return {
    reqHeaders: extractHeadersFromH3Event(event),
    cookies: extractCookiesFromH3Event(event),
    resHeaders: new Headers(),
    resolveUserId() {
      pendingUserId ??= resolveUserId();
      return pendingUserId;
    },
  };
}

/**
 * Extracts the headers of the base H3Event into a lowercase-keyed object.
 */
export function extractHeadersFromH3Event(
  event: H3Event,
): Record<string, string> {
  const headers: Record<string, string> = {};
  // h3 v2 expone headers en `event.req.headers` (Fetch API Headers).
  const fetchHeaders = event.req?.headers;
  if (fetchHeaders) {
    fetchHeaders.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
  }
  return headers;
}

/**
 * Parses the `cookie` header of the base H3Event into a key to value object.
 */
export function extractCookiesFromH3Event(
  event: H3Event,
): Record<string, string> {
  const cookieHeader = event.req?.headers.get("cookie");
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const pair of cookieHeader.split(";")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (name) cookies[name] = value;
  }
  return cookies;
}
