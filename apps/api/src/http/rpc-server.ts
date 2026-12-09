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
 * The oRPC server of the API.
 *
 * The server is built from the contract (`rootContract`), not from a list
 * of paths: a procedure that is not in the contract cannot be served, and a
 * contract that nobody serves is dead code.
 *
 * The prefix goes in `handle()`, NOT in the constructor of the handler:
 * the path of the request is the structure of the router
 * (`/rpc/auth/session`), which is why `RPCHandler` did not match (L6 of
 * `odd/tasks/prd-v5-backend-foundation.md`).
 *
 * The twelve namespaces (`auth`, `tasks`, `clients`, `incomes`, `expenses`,
 * `accounts`, `transfers`, `schedules`, `config`, `types`, `categories`,
 * `time`) are served here, and `projects` joins them (T5a, the first of the
 * new namespaces of PRD-v5 §12.3). The two legacy task endpoints and the
 * health are NOT in here: their wire is not oRPC and the router still
 * serves them by hand.
 *
 * `schedules` are the recurring billing rules and `time` is the timer
 * (S4: one word, one meaning).
 */
export const RPC_PREFIX = "/rpc";

/**
 * The dependencies of the server: each namespace brings its use cases.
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
   * Answers the request if its path matches a procedure of the contract.
   *
   * It returns `null` when it does not match: the router goes on with the
   * legacy endpoints that are outside the contract (`tasks/types-for-form`,
   * `tasks/categories-by-type` and `health`) and, if those do not match
   * either, with the 404 in plain text.
   */
  handle(request: Request, context: RpcContext): Promise<Response | null>;
}

/**
 * Translates a procedure error into the error envelope of the API.
 *
 * The API already had an error contract (`mapDomainErrorToStatus`): a
 * discriminated `code`, a status and a message. It is kept as it is so the
 * frontend and the integration suites do not change.
 */
function toApiError(error: unknown): ORPCError<string, unknown> {
  if (error instanceof ORPCError) {
    // The framework validates the input and throws BAD_REQUEST. The API
    // calls that error VALIDATION_ERROR (it is what the client expected
    // before the oRPC server).
    if (error.code === "BAD_REQUEST") {
      return new ORPCError("VALIDATION_ERROR", {
        status: 400,
        defined: true,
        message: "Validation failed",
      });
    }
    // Internal error of the framework (the validation of the output, for
    // example): the message can carry internal detail, so it is not
    // leaked.
    if (error.code === "INTERNAL_SERVER_ERROR") {
      return new ORPCError("INTERNAL_SERVER_ERROR", {
        status: 500,
        defined: true,
        message: "Internal Server Error",
      });
    }
    return error;
  }

  // Malformed body: the input could not even be parsed. It is an error of
  // the client (400), not a failure of the server (before T2b it was one
  // too: the h3 handler answered 400 VALIDATION_ERROR).
  if (error instanceof SyntaxError) {
    return new ORPCError("VALIDATION_ERROR", {
      status: 400,
      defined: true,
      message: "Validation failed",
    });
  }

  // Domain errors: the same map the H3 handlers used.
  const { status, body } = mapDomainErrorToStatus(error);
  return new ORPCError(body.code, {
    status,
    defined: body.defined,
    message: body.message,
  });
}

/**
 * The types of the error plugin, derived from the ones the handler exposes:
 * the `init` of a plugin receives the options of the handler and can
 * register request interceptors.
 */
type RpcHandlerPlugin = NonNullable<
  RPCHandlerOptions<RpcContext>["plugins"]
>[number];

/**
 * The plugin that builds the error response.
 *
 * The codec of oRPC (`StandardRPCCodec`) nests the error under `json`, which
 * is what the client of `@orpc/client` expects. The API always sent the
 * error flat (`{ defined, code, status, message }`) and that is how the
 * frontend and the integration suites read it: this plugin builds it flat,
 * at the edge, without changing the error contract.
 *
 * It is a request interceptor (not a root one): the `ResponseHeadersPlugin`
 * is a root one, so it merges the headers of the context (the `Set-Cookie`
 * of the session) into the response that leaves, be it a success or an
 * error.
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
 * Builds the oRPC server of the API.
 *
 * The router is built with `implement(rootContract)`: the procedures are
 * implemented against the contract, so the input is validated with the
 * schema of the contract and the output is validated against the same
 * schema.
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
