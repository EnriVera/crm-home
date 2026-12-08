import type { H3Event } from "h3";
import { getHeader } from "h3";
import { Unauthorized } from "../domain/errors";
import type { RpcContext } from "./orpc-bridge";

/**
 * El `userId` del request.
 *
 * Antes venía del header `X-User-Id` que inyectaba la tabla de dispatch
 * con el userId resuelto de la cookie de sesión. Con el servidor oRPC la
 * identidad sale de la sesión y viaja en el contexto: `requireUserId` la
 * pide y tira `Unauthorized` si no hay.
 *
 * `readUserId` (el header) queda solo para los dos endpoints legacy que
 * siguen servidos a mano (`tasks/types-for-form` y
 * `tasks/categories-by-type`): son handlers `H3Event` y el router les
 * inyecta el header igual que antes.
 */
export async function requireUserId(context: RpcContext): Promise<string> {
  const userId = await context.resolveUserId();
  if (!userId) {
    throw new Unauthorized("Authentication required");
  }
  return userId;
}

/**
 * El `userId` de un handler `H3Event` legacy.
 *
 * El header `X-User-Id` lo inyecta el router desde la cookie de sesión.
 * Sin ese header el request no tiene identidad y se rechaza.
 */
export function readUserId(event: H3Event): string {
  const userId = getHeader(event, "x-user-id");
  if (!userId) {
    throw new Unauthorized("Missing X-User-Id header");
  }
  return userId;
}
