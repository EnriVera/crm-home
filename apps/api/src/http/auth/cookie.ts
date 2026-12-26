/**
 * Cookie de sesión.
 *
 * El contexto `auth` se sirve por el servidor oRPC: una procedure no
 * devuelve headers, escribe el `Set-Cookie` en el contexto de la request
 * (`RpcContext.resHeaders`) y el `ResponseHeadersPlugin` lo merges a la
 * response final. Por eso la cookie se serializa acá como string y no con
 * `setCookie` de h3 (que escribe en el `H3Event`).
 *
 * El formato es el mismo que produce `setCookie`/`deleteCookie` de h3
 * (mismo orden de atributos), para que el navegador no vea un cambio en la
 * cookie que ya tenía.
 */
export const SESSION_COOKIE_NAME = "crm_session";
export const SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * ¿La cookie lleva el atributo `Secure`?
 *
 * En producción (o en cualquier entorno que no lo desactive explícitamente)
 * sí: la cookie de sesión es httpOnly y sólo viaja por HTTPS.
 */
function isSecureCookie(): boolean {
  return process.env.SESSION_COOKIE_SECURE !== "false";
}

/** Atributos comunes a la cookie de sesión y a su versión expirada. */
function sessionCookieAttributes(): string[] {
  return [
    "Path=/",
    "HttpOnly",
    ...(isSecureCookie() ? ["Secure"] : []),
    "SameSite=Lax",
  ];
}

/**
 * Cookie de sesión viva: `crm_session=<token>; Max-Age=2592000; Path=/;
 * HttpOnly; SameSite=Lax`.
 */
export function serializeSessionCookie(token: string): string {
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`,
    ...sessionCookieAttributes(),
  ].join("; ");
}

/**
 * Cookie de sesión expirada: `crm_session=; Max-Age=0; Path=/; HttpOnly;
 * SameSite=Lax`. Es lo que contesta el logout.
 */
export function serializeExpiredSessionCookie(): string {
  return [
    `${SESSION_COOKIE_NAME}=`,
    "Max-Age=0",
    ...sessionCookieAttributes(),
  ].join("; ");
}
