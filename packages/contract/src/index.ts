/**
 * @crm/contract: single source of truth for every entity, request, and
 * response shape shared between apps/api (backend) and apps/web (the Nuxt
 * frontend), plus any future client.
 *
 * The backend defines the orpc procedures against these schemas; the
 * frontend imports the same schemas to type its use cases and ports.
 * Never define a zod schema for an entity twice.
 */

import { oc } from "@orpc/contract";
import { authContract } from "./auth";
import { clientsContract } from "./client";
import { categoriesContract } from "./config/categories-contracts";
import { configContract } from "./config/contracts";
import { typesContract } from "./config/types-contracts";
import {
  accountsContract,
  expensesContract,
  incomesContract,
  transfersContract,
} from "./finance";
import { schedulesContract } from "./schedule";
import { projectsContract } from "./project";
import { tasksContract } from "./task";
import { timeContract } from "./time";

export * as Task from "./task";
export * as Schedule from "./schedule";
export * as Client from "./client";
export * as Project from "./project";
export * as Auth from "./auth";
export * as Config from "./config";
export * as Finance from "./finance";
export * as Shared from "./shared";
/** The namespace `time`: the TIMER (bar, history and chart). */
export * as Time from "./time";
/**
 * The schemas of the timer also come out flat from the root.
 *
 * The map of `exports` of the package (`packages/contract/package.json`)
 * cannot win the entry `./time` in this unit (the file is outside the
 * allowed surfaces), so `@crm/contract/time` does not resolve: the API
 * imports the schemas of the timer from the root.
 */
export * from "./time/timer-contracts.js";

/**
 * The root contract of the oRPC server.
 *
 * Its keys are the segments the frontend already sends
 * (`apps/web/app/shared/vendor/orpc/client.ts`): `auth`, `tasks`,
 * `clients`, `incomes`, `expenses`, `accounts`, `transfers`, `schedules`,
 * `config`, `types`, `categories`, `time`. `projects` joins with the
 * table `project` (T5a): the frontend does not send it yet (its web half is
 * T5b), but the namespace has to be declared here for the server to be
 * able to serve it.
 *
 * One word, one meaning (S4): `schedules` are the recurring billing rules
 * and `time` is the timer.
 *
 * The structure IS the route: oRPC matches by the properties of the router
 * (`/rpc/auth/session`), not by metadata of the contract. The prefix
 * `/rpc` goes in `handle()`, not in the constructor of the handler
 * (L6, T1).
 *
 * The twelve keys are served by the oRPC server (T2b): the server is built
 * with `implement(rootContract)`, so a procedure that is not here cannot be
 * served and a contract that nobody serves is dead code.
 *
 * Two endpoints stay outside the contract on purpose (they live in the
 * router, `apps/api/src/http/router.ts`): `tasks/types-for-form` and
 * `tasks/categories-by-type`. Their wire is NOT oRPC: they return a plain
 * JSON array and read the input from the QUERY STRING, not from the body,
 * and the frontend consumes them with a raw `fetch`
 * (`apps/web/app/shared/vendor/orpc/client.ts:742`). Moving them to the
 * oRPC server would change their wire (the `{json: ...}` envelope) and
 * would break the frontend, which this unit does not touch.
 */
export const rootContract = oc.router({
  auth: authContract,
  tasks: tasksContract,
  clients: clientsContract,
  incomes: incomesContract,
  expenses: expensesContract,
  accounts: accountsContract,
  transfers: transfersContract,
  schedules: schedulesContract,
  config: configContract,
  types: typesContract,
  categories: categoriesContract,
  time: timeContract,
  projects: projectsContract,
});
