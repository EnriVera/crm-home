import type { H3Event } from "h3";
import type { GetHealth } from "../application/health/get-health";
import type { GetSession } from "../application/auth/get-session";
import {
  createListCategoriesByTypeHandler,
  createListTypesForFormHandler,
} from "./tasks/tasks-routes";
import { createRpcContext } from "./rpc-context";
import { createRpcServer, type RpcServerDependencies } from "./rpc-server";

/**
 * HTTP RPC handler: the oRPC server and the three endpoints that stay
 * outside of it.
 *
 * This module used to have TWO paths: the oRPC server (which served only
 * `auth`) and a manual dispatch table with the other eleven namespaces.
 * The table died with T2b: the twelve namespaces are served by the oRPC
 * server (`rpc-server.ts`), which matches by the structure of the contract
 * (`/rpc/auth/session` becomes `auth.session`).
 *
 * Three endpoints are NOT oRPC procedures and are still served by hand:
 *
 * 1. `tasks/types-for-form` and `tasks/categories-by-type`: their wire is
 *    not oRPC (they return a plain JSON array, not the `{json: ...}`
 *    envelope) and their input travels in the QUERY STRING, not in the
 *    body. The frontend consumes them with a raw `fetch`
 *    (`apps/web/app/shared/vendor/orpc/client.ts`), so moving them to the
 *    oRPC server would change their wire and break the frontend, which
 *    this unit does not touch.
 * 2. `health`: a liveness probe that returns plain JSON, not the oRPC
 *    envelope. NOTE: today it returns `{}`, because `getHealth.execute()`
 *    is a Promise and `Response.json` serialises it empty. It is kept as it
 *    is (S3, the wire is not touched by this unit); the probe that does
 *    return `{status, timestamp}` is `GET /health` (the route of nitro).
 *
 * The ORPC protocol wrapping is done by the codec of oRPC
 * (`StandardRPCCodec`): request body `{json: input}` becomes the input,
 * response body on success `{json: output}`.
 */

export interface RouterDependencies extends RpcServerDependencies {
  getHealth: GetHealth;
}

export function createRpcHandler(
  deps: RouterDependencies,
): (event: H3Event) => Promise<Response> {
  const rpcServer = createRpcServer(deps);

  // The two legacy endpoints of tasks: they stay `H3Event` handlers
  // because their wire is not oRPC (see the note of the module).
  const typesForFormH3 = createListTypesForFormHandler(deps);
  const categoriesByTypeH3 = createListCategoriesByTypeHandler(deps);

  return async (event: H3Event): Promise<Response> => {
    // SAFETY: `new URL(...)` can throw if the URL is malformed; in practice
    // nitro guarantees well-formed URLs, but the try/catch is defensive for
    // the tests that pass a mock event with an empty URL.
    let path: string;
    try {
      path = new URL(event.req.url).pathname;
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    // The oRPC server: the real path. It matches by the structure of the
    // contract (`/rpc/auth/session` becomes `auth.session`) and the
    // `RPCHandler` of oRPC serves it. The twelve namespaces go through here.
    //
    // The context carries the cookie and the headers of the request, and
    // resolves the `userId` of the session (lazy: the procedures of `auth`
    // read the cookie themselves and need no lookup).
    const context = createRpcContext(event, () =>
      resolveUserIdFromSession(event, deps.getSession),
    );

    const orpcResponse = await rpcServer.handle(event.req, context);
    if (orpcResponse) {
      return orpcResponse;
    }

    // The legacy endpoints, outside the contract.
    // The userId is resolved from the session cookie once per request (the
    // legacy handlers read it as the `X-User-Id` header).
    const userIdFromSession = await context.resolveUserId();
    const eventWithUserId =
      userIdFromSession === null
        ? event
        : withRequestHeader(event, "x-user-id", userIdFromSession);

    // `tasks.types-for-form` and `tasks.categories-by-type` exist as
    // H3Event handlers but NOT in the contract: their wire is a plain JSON
    // array and they read the input from the query string.
    //
    // Both kebab and camelCase are accepted because the ORPC client keeps
    // the property name of the procedure as the segment of the path (no
    // kebab translation).
    //
    // The session is mandatory here: these handlers read the userId from a
    // header the client sends. Without a session the raw `event` keeps the
    // `x-user-id` of the caller, and a caller without a cookie could read
    // the categories of another user.
    const legacyPath =
      path === "/rpc/tasks/types-for-form" ||
      path === "/rpc/tasks/typesForForm" ||
      path === "/rpc/tasks/categories-by-type" ||
      path === "/rpc/tasks/categoriesByType";
    if (legacyPath) {
      if (userIdFromSession === null) {
        return Response.json(
          {
            defined: true,
            code: "UNAUTHORIZED",
            message: "Authentication required",
          },
          { status: 401 },
        );
      }
      if (path.startsWith("/rpc/tasks/types")) {
        return typesForFormH3(eventWithUserId);
      }
      return categoriesByTypeH3(eventWithUserId);
    }

    // Health: a simple route with no ORPC wrapping (the native h3 behaviour
    // is kept).
    if (path === "/rpc/health") {
      return Response.json(deps.getHealth.execute());
    }

    // Unknown path: 404 in plain text.
    // The oRPC server did not match and there is no legacy endpoint for the
    // path: the response is plain text, NOT an oRPC envelope (S3).
    console.warn(`[rpc] no procedure found for ${event.req.method} ${path}`);
    return new Response("Not Found", { status: 404 });
  };
}

// SAFETY: the helpers below are internal to the module (not exported)
// because only the `createRpcHandler` uses them.

/**
 * Extracts the session token from the `crm_session` cookie of the incoming
 * request and validates it with the `GetSession` use case. It returns
 * `user.id` if the session is valid, and `null` if there is no cookie, or
 * it is invalid, or it expired.
 *
 * The point is NOT to break the public procedures (without session) that
 * take a `null` and go on with their normal flow; the authenticated
 * procedures ask the context for the userId (`requireUserId`) and get an
 * `Unauthorized` when there is none.
 */
async function resolveUserIdFromSession(
  event: H3Event,
  getSession: GetSession,
): Promise<string | null> {
  const cookieHeader = event.req?.headers?.get("cookie");
  if (!cookieHeader) return null;
  const match = /(?:^|;\s*)crm_session=([^;]+)/.exec(cookieHeader);
  const token = match?.[1]?.trim();
  if (!token) return null;
  try {
    const result = await getSession.execute({ token });
    return result?.user.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Clones the `event.req` (Fetch Request) adding one header. The headers of
 * a Fetch Request are immutable, so a new Request has to be built keeping
 * the original method, url, body and headers.
 *
 * The body Blob travels as a stream (it is not consumed in the clone) so
 * the later read of the body by `readValidatedBody` in the handler does not
 * break. The cast to `H3Event` is needed because `event.node`/`res` are
 * not officially optional shapes in `H3Event`.
 *
 * Only the two legacy endpoints of tasks use it: the rest of the
 * namespaces take the `userId` from the oRPC context.
 */
function withRequestHeader(
  event: H3Event,
  key: string,
  value: string,
): H3Event {
  const req = event.req;
  const newHeaders = new Headers(req.headers);
  newHeaders.set(key, value);
  const clonedReq = new Request(req.url, {
    method: req.method,
    headers: newHeaders,
    body: req.body,
    // signal/duplex: it is not carried over because they are never set in
    // this bridge.
  });
  return {
    ...event,
    req: clonedReq,
    // `res` is a getter of the prototype of H3Event, not an own property:
    // the spread above loses it and `event.res` stays undefined. h3 v2
    // writes the cookies there (`deleteCookie` goes to `event.res.headers`),
    // so without this `auth.logout` blew up with "Cannot read properties
    // of null".
    res: event.res,
  } as H3Event;
}
