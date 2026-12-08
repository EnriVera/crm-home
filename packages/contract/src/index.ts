/**
 * @crm/contract — single source of truth for every entity, request, and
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
import { schedulesContract, timerContract } from "./schedule";
import { tasksContract } from "./task";

export * as Task from "./task";
export * as Schedule from "./schedule";
export * as Client from "./client";
export * as Auth from "./auth";
export * as Config from "./config";
export * as Finance from "./finance";
export * as Shared from "./shared";

/**
 * Contract raíz del servidor oRPC.
 *
 * Sus claves son los segmentos que el frontend ya manda
 * (`apps/web/app/shared/vendor/orpc/client.ts`): `auth`, `tasks`,
 * `clients`, `incomes`, `expenses`, `accounts`, `transfers`, `schedules`,
 * `config`, `types`, `categories`, `timers`.
 *
 * La estructura ES la ruta: oRPC matchea por las propiedades del router
 * (`/rpc/auth/session`), no por metadata del contract. El prefijo `/rpc`
 * va en `handle()`, no en el constructor del handler (L6, T1).
 *
 * Las doce claves están servidas por el servidor oRPC (T2b): el servidor
 * se arma con `implement(rootContract)`, así que una procedure que no esté
 * acá no se puede servir y un contract que nadie sirve es código muerto.
 *
 * Dos endpoints quedan fuera del contract a propósito (vive en el router,
 * `apps/api/src/http/router.ts`): `tasks/types-for-form` y
 * `tasks/categories-by-type`. Su wire NO es oRPC — devuelven un array JSON
 * pelado y leen el input del QUERY STRING, no del body — y el frontend los
 * consume con un `fetch` crudo
 * (`apps/web/app/shared/vendor/orpc/client.ts:742`). Moverlos al servidor
 * oRPC les cambiaría el wire (el envelope `{json: …}`) y rompería el
 * frontend, que no se toca en esta unidad.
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
  timers: timerContract,
});
