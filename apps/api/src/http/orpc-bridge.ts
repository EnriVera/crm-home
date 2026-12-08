import type { H3Event } from "h3";

/**
 * Contexto oRPC de la API.
 *
 * Antes este módulo era el *bridge* entre el protocolo oRPC y los handlers
 * `H3Event`: materializaba un evento híbrido (`buildH3EventFromBase`),
 * invocaba el handler y normalizaba su respuesta (`invokeH3HandlerAndParse`).
 * Todo eso murió con la tabla de dispatch manual de `router.ts` (T2b): los
 * doce namespaces los sirve el servidor oRPC (`rpc-server.ts`), y una
 * procedure oRPC recibe su input como argumento — no necesita un `H3Event`.
 *
 * Lo que queda es el contexto: lo que el request trae (headers, cookies) y
 * lo que la respuesta lleva (los `Set-Cookie`).
 *
 * El nombre del archivo quedó viejo: `orpc-bridge` ya no bridgea nada.
 * Renombrarlo a `rpc-context.ts` es una operación de un solo `git mv` que
 * queda para el PR que cierre la deuda de nombres.
 */

/** Lo que una procedure oRPC recibe como contexto. */
export interface RpcContext {
  /** Headers del request original (lowercase keys). */
  readonly reqHeaders: Record<string, string>;
  /** Cookies del request original parseadas (clave → valor). */
  readonly cookies: Record<string, string>;
  /**
   * Headers de la respuesta. Acá viaja el `Set-Cookie` de la sesión: una
   * procedure no devuelve headers, los escribe en el contexto y el
   * `ResponseHeadersPlugin` los merges a la response final.
   */
  readonly resHeaders: Headers;
  /**
   * El `userId` del request, resuelto desde la cookie de sesión.
   *
   * Es lazy a propósito: los procedures de `auth` leen la cookie ellos
   * mismos (y no necesitan un lookup a la base), y una request que no
   * matchea ninguna procedure no lo paga. La resolución se memoiza para
   * que una request no pegue a la base dos veces.
   *
   * `null` = no hay cookie de sesión, o la sesión no es válida.
   */
  resolveUserId(): Promise<string | null>;
}

/**
 * Las opciones que oRPC le pasa a una procedure: el input ya validado por
 * el schema del contract y el contexto de la request.
 */
export interface ProcedureOptions<TInput> {
  input: TInput;
  context: RpcContext;
}

/**
 * Arma el contexto oRPC de una request de h3.
 *
 * `resolveUserId` es el callback que sabe leer la sesión (lo inyecta el
 * router, que tiene el caso de uso `GetSession`).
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
 * Extrae los headers del H3Event base en un objeto lowercase-keyed.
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
 * Parsea el header `cookie` del H3Event base en un objeto clave→valor.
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
