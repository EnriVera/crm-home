import type { H3Event } from "h3";
import type { GetHealth } from "../application/health/get-health";
import type { GetSession } from "../application/auth/get-session";
import {
  createListCategoriesByTypeHandler,
  createListTypesForFormHandler,
} from "./tasks/tasks-routes";
import { createRpcContext } from "./orpc-bridge";
import { createRpcServer, type RpcServerDependencies } from "./rpc-server";

/**
 * HTTP RPC handler: el servidor oRPC y los tres endpoints que quedan
 * fuera de él.
 *
 * Antes este módulo tenía DOS caminos: el servidor oRPC (que servía solo
 * `auth`) y una tabla de dispatch manual con los otros once namespaces.
 * La tabla murió con T2b: los doce namespaces los sirve el servidor oRPC
 * (`rpc-server.ts`), que matchea por la estructura del contract
 * (`/rpc/auth/session` → `auth.session`).
 *
 * Quedan tres endpoints que NO son procedures oRPC y siguen servidos a
 * mano:
 *
 * 1. `tasks/types-for-form` y `tasks/categories-by-type`: su wire no es
 *    oRPC (devuelven un array JSON pelado, no el envelope `{json: …}`) y su
 *    input viaja en el QUERY STRING, no en el body. El frontend los consume
 *    con un `fetch` crudo (`apps/web/app/shared/vendor/orpc/client.ts`),
 *    así que moverlos al servidor oRPC les cambiaría el wire y rompería el
 *    frontend — que no se toca en esta unidad.
 * 2. `health`: un probe de vida que devuelve JSON plano, no el envelope
 *    oRPC. OJO: hoy devuelve `{}` — `getHealth.execute()` es una Promise y
 *    `Response.json` la serializa vacía. Se conserva tal cual (S3, el wire
 *    no se toca en esta unidad); el probe que sí devuelve
 *    `{status, timestamp}` es `GET /health` (la ruta de nitro).
 *
 * El wrapping de protocolo ORPC lo hace el codec de oRPC
 * (`StandardRPCCodec`): request body `{json: input}` → input, response
 * body success `{json: output}`.
 */

export interface RouterDependencies extends RpcServerDependencies {
  getHealth: GetHealth;
}

export function createRpcHandler(
  deps: RouterDependencies,
): (event: H3Event) => Promise<Response> {
  const rpcServer = createRpcServer(deps);

  // Los dos endpoints legacy de tasks: siguen siendo handlers `H3Event`
  // porque su wire no es oRPC (ver la nota del módulo).
  const typesForFormH3 = createListTypesForFormHandler(deps);
  const categoriesByTypeH3 = createListCategoriesByTypeHandler(deps);

  return async (event: H3Event): Promise<Response> => {
    // SAFETY: `new URL(...)` puede tirar si la URL es malformada; en la
    // práctica nitro garantiza URLs bien-formadas, pero el try/catch es
    // defensivo para tests que pasen un mock event con URL vacía.
    let path: string;
    try {
      path = new URL(event.req.url).pathname;
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    // Servidor oRPC: el camino real. Matchea por la estructura del
    // contract (`/rpc/auth/session` → `auth.session`) y lo sirve el
    // `RPCHandler` de oRPC. Los doce namespaces pasan por acá.
    //
    // El contexto lleva la cookie y los headers del request, y resuelve el
    // `userId` de la sesión (lazy: los procedures de `auth` leen la cookie
    // ellos mismos y no necesitan el lookup).
    const context = createRpcContext(event, () =>
      resolveUserIdFromSession(event, deps.getSession),
    );

    const orpcResponse = await rpcServer.handle(event.req, context);
    if (orpcResponse) {
      return orpcResponse;
    }

    // ─── Endpoints legacy (fuera del contract) ───────────────────────────
    // Resolver userId desde session cookie una sola vez por request (los
    // handlers legacy lo leen como header `X-User-Id`).
    const userIdFromSession = await context.resolveUserId();
    const eventWithUserId =
      userIdFromSession === null
        ? event
        : withRequestHeader(event, "x-user-id", userIdFromSession);

    // `tasks.types-for-form` y `tasks.categories-by-type` existen como
    // handlers H3Event pero NO en el contract: su wire es un array JSON
    // pelado y leen el input del query string.
    //
    // Aceptamos kebab y camelCase porque el cliente ORPC preserva el
    // property name del procedure como segment del path (no kebab-translate).
    //
    // La sesión es obligatoria acá: estos handlers leen el userId de un
    // header que manda el cliente. Sin sesión, el `event` crudo conserva el
    // `x-user-id` del caller — un caller sin cookie podría leer las
    // categories de otro usuario.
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

    // Health: ruta simple sin wrap ORPC (mantenemos el comportamiento h3 nativo)
    if (path === "/rpc/health") {
      return Response.json(deps.getHealth.execute());
    }

    // ─── Path desconocido: 404 en texto plano ─────────────────────────────
    // El servidor oRPC no matcheó y no hay ningún endpoint legacy para el
    // path: la respuesta es texto plano, NO un envelope oRPC (S3).
    console.warn(`[rpc] no procedure found for ${event.req.method} ${path}`);
    return new Response("Not Found", { status: 404 });
  };
}

// SAFETY: helpers de soporte abajo son internos al módulo (no exportados)
// porque solo el `createRpcHandler` los usa.

/**
 * Extrae el token de sesión del cookie `crm_session` del incoming request
 * y lo valida con el `GetSession` use case. Devuelve `user.id` si la sesión
 * es válida, `null` si no hay cookie / es inválida / expirada.
 *
 * La idea es NO romper las procedures públicas (sin sesión) que reciben
 * `null` y siguen su flow normal; las procedures autenticadas piden el
 * userId al contexto (`requireUserId`) y reciben `Unauthorized` si no hay.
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
 * Clona el `event.req` (Fetch Request) agregando un header extra. Los
 * Fetch Request headers son inmutables, así que tenemos que construir un
 * Request nuevo preservando method/url/body/headers originales.
 *
 * El body Blob se pasa como stream (no se consume en la clonación) para
 * no romper la lectura posterior del body por `readValidatedBody` en el
 * handler. El cast a `H3Event` es necesario porque `event.node`/`res` no
 * son shapes oficialmente opcionales en `H3Event`.
 *
 * Solo lo usan los dos endpoints legacy de tasks: el resto de los
 * namespaces toman el `userId` del contexto oRPC.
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
    // signal/duplex: no se propaga porque nunca se setean en este bridge.
  });
  return {
    ...event,
    req: clonedReq,
    // `res` es un getter del prototype de H3Event, no una propiedad propia:
    // el spread de arriba lo pierde y `event.res` queda undefined. h3 v2
    // escribe las cookies ahí (`deleteCookie` → `event.res.headers`), así que
    // sin esto `auth.logout` reventaba con "Cannot read properties of null".
    res: event.res,
  } as H3Event;
}
