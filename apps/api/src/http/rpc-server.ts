import { implement, ORPCError } from "@orpc/server";
import { RPCHandler, type RPCHandlerOptions } from "@orpc/server/fetch";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import { rootContract } from "@crm/contract";
import {
  createAuthProcedures,
  type AuthRouteDependencies,
} from "./auth/auth-routes";
import { mapDomainErrorToStatus } from "./error-mapping";
import type { RpcContext } from "./orpc-bridge";

/**
 * Servidor oRPC de la API.
 *
 * Por qué existe (y por qué antes no había uno):
 * El router sirve las procedures con una tabla de dispatch escrita a mano
 * (`apps/api/src/http/router.ts`). La causa de que `RPCHandler` no matcheara
 * —siete rounds de intento— está diagnosticada y reproducida en L6 del
 * `odd/tasks/prd-v5-backend-foundation.md`: el path de la request es la
 * estructura del router (`/rpc/auth/session`), y el prefijo `/rpc` va en
 * `handle()`, NO en el constructor del handler.
 *
 * El servidor se arma desde el contract (`rootContract`), no desde una
 * lista de paths: una procedure que no está en el contract no se puede
 * servir, y un contract que nadie sirve es código muerto.
 */

/** Prefijo con el que se monta el servidor oRPC. */
export const RPC_PREFIX = "/rpc";

/**
 * Dependencias del servidor oRPC.
 *
 * Hoy es solo el contexto `auth`; cada namespace que se mueva al servidor
 * oRPC suma sus use cases acá (T2b).
 */
export type RpcServerDependencies = AuthRouteDependencies;

export interface RpcServer {
  /**
   * Responde la request si su path matchea una procedure del contract.
   *
   * Devuelve `null` cuando no matchea: el router sigue con su tabla de
   * dispatch para los namespaces que todavía no se movieron (T2b).
   */
  handle(request: Request, context: RpcContext): Promise<Response | null>;
}

/**
 * Traduce un error de procedure al envelope de error de la API.
 *
 * La API ya tenía un contrato de errores (`mapDomainErrorToStatus`): un
 * `code` discriminado, un status y un mensaje. Se conserva tal cual para
 * que el frontend y las suites de integración no cambien.
 */
function toApiError(error: unknown): ORPCError<string, unknown> {
  if (error instanceof ORPCError) {
    // El framework valida el input y tira BAD_REQUEST. La API llama
    // VALIDATION_ERROR a ese error (es lo que esperaba el cliente desde
    // antes del servidor oRPC).
    if (error.code === "BAD_REQUEST") {
      return new ORPCError("VALIDATION_ERROR", {
        status: 400,
        defined: true,
        message: "Validation failed",
      });
    }
    return error;
  }

  // Errores de dominio: el mismo mapa que usaban los handlers H3.
  const { status, body } = mapDomainErrorToStatus(error);
  return new ORPCError(body.code, {
    status,
    defined: body.defined,
    message: body.message,
  });
}

/**
 * Tipos del plugin de error, derivados de los que expone el handler: el
 * `init` de un plugin recibe las opciones del handler y puede registrar
 * interceptors de request.
 */
type RpcHandlerPlugin = NonNullable<
  RPCHandlerOptions<RpcContext>["plugins"]
>[number];

/**
 * Plugin que arma la response de error.
 *
 * El codec de oRPC (`StandardRPCCodec`) anida el error bajo `json`, que es
 * lo que espera el cliente de `@orpc/client`. La API, en cambio, siempre
 * mandó el error plano (`{ defined, code, status, message }`) y así lo leen
 * el frontend y las suites de integración: este plugin lo arma plano, en el
 * borde, sin cambiar el contrato de errores.
 *
 * Es un interceptor de request (no de root): el `ResponseHeadersPlugin` es
 * de root, así que mergea los headers del contexto —el `Set-Cookie` de la
 * sesión— a la response que salga, sea de éxito o de error.
 */
const apiErrorEnvelopePlugin: RpcHandlerPlugin = {
  init(options) {
    options.interceptors ??= [];
    options.interceptors.push(async (interceptorOptions) => {
      try {
        return await interceptorOptions.next();
      } catch (error) {
        const apiError = toApiError(error);
        return {
          matched: true,
          response: {
            status: apiError.status,
            headers: { "content-type": "application/json" },
            body: apiError.toJSON(),
          },
        };
      }
    });
  },
};

/**
 * Construye el servidor oRPC de la API.
 *
 * El router se arma con `implement(rootContract)`: las procedures se
 * implementan contra el contract, así que el input se valida con el schema
 * del contract y el output se valida contra el mismo schema.
 */
export function createRpcServer(deps: RpcServerDependencies): RpcServer {
  const impl = implement(rootContract).$context<RpcContext>();
  const auth = createAuthProcedures(deps);

  const router = impl.router({
    auth: {
      requestOtp: impl.auth.requestOtp.handler(auth.requestOtp),
      verifyOtp: impl.auth.verifyOtp.handler(auth.verifyOtp),
      logout: impl.auth.logout.handler(auth.logout),
      session: impl.auth.session.handler(auth.session),
      updateTheme: impl.auth.updateTheme.handler(auth.updateTheme),
      updateProfile: impl.auth.updateProfile.handler(auth.updateProfile),
    },
  });

  const handler = new RPCHandler(router, {
    plugins: [new ResponseHeadersPlugin(), apiErrorEnvelopePlugin],
  });

  return {
    async handle(request, context) {
      const result = await handler.handle(request, {
        prefix: RPC_PREFIX,
        context,
      });
      if (!result.matched) {
        return null;
      }
      return result.response;
    },
  };
}
