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
 * T2a mueve solo `auth` al servidor oRPC; los demás namespaces siguen
 * servidos por la tabla de dispatch de `apps/api/src/http/router.ts` y se
 * suman acá uno por uno (T2b), sin reescribir lo que ya está.
 */
export const rootContract = oc.router({
  auth: authContract,
});
