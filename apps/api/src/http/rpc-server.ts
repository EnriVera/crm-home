import { implement, ORPCError } from "@orpc/server";
import { RPCHandler, type RPCHandlerOptions } from "@orpc/server/fetch";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import { rootContract } from "@crm/contract";
import {
  createAuthProcedures,
  type AuthRouteDependencies,
} from "./auth/auth-routes";
import {
  createTaskProcedures,
  type TasksRouteDependencies,
} from "./tasks/tasks-routes";
import {
  createClientProcedures,
  type ClientsRouteDependencies,
} from "./clients/clients-routes";
import {
  createIncomeProcedures,
  type IncomesRouteDependencies,
} from "./incomes/incomes-routes";
import {
  createExpenseProcedures,
  type ExpensesRouteDependencies,
} from "./expenses/expenses-routes";
import {
  createTransferProcedures,
  type TransfersRouteDependencies,
} from "./transfers/transfers-routes";
import {
  createScheduleProcedures,
  type SchedulesRouteDependencies,
} from "./schedules/schedules-routes";
import {
  createConfigProcedures,
  type ConfigRouteDependencies,
} from "./config/config-routes";
import {
  createTypeProcedures,
  type TypesRouteDependencies,
} from "./types/types-routes";
import {
  createCategoryProcedures,
  type CategoriesRouteDependencies,
} from "./categories/categories-routes";
import {
  createTimerProcedures,
  type TimerRouteDependencies,
} from "./time/timer-routes";
import {
  createAccountProcedures,
  type AccountsRouteDependencies,
} from "./accounts/accounts-routes";
import {
  createProjectProcedures,
  type ProjectRouteDependencies,
} from "./project/project-routes";
import { mapDomainErrorToStatus } from "./error-mapping";
import type { RpcContext } from "./rpc-context";

/**
 * Servidor oRPC de la API.
 *
 * Por qué existe (y por qué antes no había uno):
 * El router servía las procedures con una tabla de dispatch escrita a mano
 * (`apps/api/src/http/router.ts`). La causa de que `RPCHandler` no matcheara
 * —siete rounds de intento— está diagnosticada y reproducida en L6 del
 * `odd/tasks/prd-v5-backend-foundation.md`: el path de la request es la
 * estructura del router (`/rpc/auth/session`), y el prefijo `/rpc` va en
 * `handle()`, NO en el constructor del handler.
 *
 * El servidor se arma desde el contract (`rootContract`), no desde una
 * lista de paths: una procedure que no está en el contract no se puede
 * servir, y un contract que nadie sirve es código muerto.
 *
 * Los doce namespaces (`auth`, `tasks`, `clients`, `incomes`, `expenses`,
 * `accounts`, `transfers`, `schedules`, `config`, `types`, `categories`,
 * `time`) los sirve este servidor (T2b). `projects` se suma con T5a, el
 * primero de los namespaces nuevos de PRD-v5 §12.3. Lo que NO entra acá
 * son los dos endpoints legacy de tasks y el health: su wire no es oRPC y
 * siguen servidos a mano por el router.
 *
 * `schedules` son las reglas recurrentes de cobro y `time` es el timer
 * (S4: una palabra, un significado).
 */

/** Prefijo con el que se monta el servidor oRPC. */
export const RPC_PREFIX = "/rpc";

/**
 * Dependencias del servidor oRPC.
 *
 * Son las de los doce contextos: cada namespace aporta sus casos de uso.
 */
export type RpcServerDependencies = AuthRouteDependencies &
  TasksRouteDependencies &
  ClientsRouteDependencies &
  IncomesRouteDependencies &
  ExpensesRouteDependencies &
  TransfersRouteDependencies &
  SchedulesRouteDependencies &
  ConfigRouteDependencies &
  TypesRouteDependencies &
  CategoriesRouteDependencies &
  TimerRouteDependencies &
  AccountsRouteDependencies &
  ProjectRouteDependencies;

export interface RpcServer {
  /**
   * Responde la request si su path matchea una procedure del contract.
   *
   * Devuelve `null` cuando no matchea: el router sigue con los endpoints
   * legacy que quedan fuera del contract (`tasks/types-for-form`,
   * `tasks/categories-by-type` y `health`) y, si tampoco matchean, con el
   * 404 en texto plano.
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
    // Error interno del framework (por ejemplo, la validación de output):
    // el mensaje puede traer detalle interno, así que no se filtra.
    if (error.code === "INTERNAL_SERVER_ERROR") {
      return new ORPCError("INTERNAL_SERVER_ERROR", {
        status: 500,
        defined: true,
        message: "Internal Server Error",
      });
    }
    return error;
  }

  // Body malformado: el input ni siquiera se pudo parsear. Es un error
  // del cliente (400), no una falla del servidor — antes de T2b lo era
  // también (el handler de h3 respondía 400 VALIDATION_ERROR).
  if (error instanceof SyntaxError) {
    return new ORPCError("VALIDATION_ERROR", {
      status: 400,
      defined: true,
      message: "Validation failed",
    });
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
  const tasks = createTaskProcedures(deps);
  const clients = createClientProcedures(deps);
  const incomes = createIncomeProcedures(deps);
  const expenses = createExpenseProcedures(deps);
  const transfers = createTransferProcedures(deps);
  const schedules = createScheduleProcedures(deps);
  const config = createConfigProcedures(deps);
  const types = createTypeProcedures(deps);
  const categories = createCategoryProcedures(deps);
  const timers = createTimerProcedures(deps);
  const accounts = createAccountProcedures(deps);
  const projects = createProjectProcedures(deps);

  const router = impl.router({
    auth: {
      requestOtp: impl.auth.requestOtp.handler(auth.requestOtp),
      verifyOtp: impl.auth.verifyOtp.handler(auth.verifyOtp),
      logout: impl.auth.logout.handler(auth.logout),
      session: impl.auth.session.handler(auth.session),
      updateTheme: impl.auth.updateTheme.handler(auth.updateTheme),
      updateProfile: impl.auth.updateProfile.handler(auth.updateProfile),
    },
    tasks: {
      list: impl.tasks.list.handler(tasks.list),
      get: impl.tasks.get.handler(tasks.get),
      create: impl.tasks.create.handler(tasks.create),
      update: impl.tasks.update.handler(tasks.update),
      move: impl.tasks.move.handler(tasks.move),
      remove: impl.tasks.remove.handler(tasks.remove),
      states: {
        list: impl.tasks.states.list.handler(tasks.states.list),
        create: impl.tasks.states.create.handler(tasks.states.create),
        update: impl.tasks.states.update.handler(tasks.states.update),
        remove: impl.tasks.states.remove.handler(tasks.states.remove),
        reorder: impl.tasks.states.reorder.handler(tasks.states.reorder),
      },
      clients: {
        search: impl.tasks.clients.search.handler(tasks.clients.search),
      },
    },
    clients: {
      list: impl.clients.list.handler(clients.list),
      get: impl.clients.get.handler(clients.get),
      create: impl.clients.create.handler(clients.create),
      update: impl.clients.update.handler(clients.update),
      remove: impl.clients.remove.handler(clients.remove),
      dependencies: impl.clients.dependencies.handler(clients.dependencies),
    },
    incomes: {
      list: impl.incomes.list.handler(incomes.list),
      get: impl.incomes.get.handler(incomes.get),
      create: impl.incomes.create.handler(incomes.create),
      update: impl.incomes.update.handler(incomes.update),
      remove: impl.incomes.remove.handler(incomes.remove),
    },
    expenses: {
      list: impl.expenses.list.handler(expenses.list),
      get: impl.expenses.get.handler(expenses.get),
      create: impl.expenses.create.handler(expenses.create),
      update: impl.expenses.update.handler(expenses.update),
      remove: impl.expenses.remove.handler(expenses.remove),
    },
    accounts: {
      list: impl.accounts.list.handler(accounts.list),
      create: impl.accounts.create.handler(accounts.create),
    },
    transfers: {
      list: impl.transfers.list.handler(transfers.list),
      get: impl.transfers.get.handler(transfers.get),
      create: impl.transfers.create.handler(transfers.create),
      update: impl.transfers.update.handler(transfers.update),
      remove: impl.transfers.remove.handler(transfers.remove),
    },
    schedules: {
      list: impl.schedules.list.handler(schedules.list),
      get: impl.schedules.get.handler(schedules.get),
      create: impl.schedules.create.handler(schedules.create),
      update: impl.schedules.update.handler(schedules.update),
      remove: impl.schedules.remove.handler(schedules.remove),
    },
    config: {
      listApps: impl.config.listApps.handler(config.listApps),
      listCurrencies: impl.config.listCurrencies.handler(config.listCurrencies),
      createCurrency: impl.config.createCurrency.handler(config.createCurrency),
    },
    types: {
      list: impl.types.list.handler(types.list),
      create: impl.types.create.handler(types.create),
      update: impl.types.update.handler(types.update),
      remove: impl.types.remove.handler(types.remove),
    },
    categories: {
      list: impl.categories.list.handler(categories.list),
      create: impl.categories.create.handler(categories.create),
      update: impl.categories.update.handler(categories.update),
      remove: impl.categories.remove.handler(categories.remove),
    },
    time: {
      current: impl.time.current.handler(timers.current),
      start: impl.time.start.handler(timers.start),
      stop: impl.time.stop.handler(timers.stop),
      heartbeat: impl.time.heartbeat.handler(timers.heartbeat),
      history: impl.time.history.handler(timers.history),
    },
    projects: {
      list: impl.projects.list.handler(projects.list),
      get: impl.projects.get.handler(projects.get),
      create: impl.projects.create.handler(projects.create),
      update: impl.projects.update.handler(projects.update),
      archive: impl.projects.archive.handler(projects.archive),
      remove: impl.projects.remove.handler(projects.remove),
      reorder: impl.projects.reorder.handler(projects.reorder),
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
