---
title: 0003 — Contrato primero: @crm/contract como fuente única del wire api↔web
owner: TBD
sources:
  - packages/contract/src/index.ts
  - packages/contract/src/auth/contracts.ts
  - packages/contract/package.json
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/composition-root.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - odd/tasks/prd-v5-backend-foundation.md
  - docs/PRD-v5.md
verified: 340e51f
status: current
---

# 0003. Contrato primero: `@crm/contract` (zod + `@orpc/contract`) como fuente única del wire api↔web

- **Status:** accepted
- **Date:** 2026-12-08 (commits `2798e67`, "feat(api): serve auth through a real oRPC server" (T2a) y `222ee30`, "feat(api): serve every namespace through the oRPC server" (T2b))
- **Deciders:** owner del proyecto, mediante las decisiones registradas en `odd/tasks/prd-v5-backend-foundation.md` (L2: "Restaurar oRPC de verdad"; L7 y L9, T2a; L10 y L11, T2b). No hay registro de quién aprueba: TBD (owner: …).
- **Affects:** el wire entre `apps/api` y `apps/web` — auth, tasks, projects, clients, finance, time, schedules, config.

## Contexto

- `docs/PRD-v4.md` §11.1 ya fijaba el stack del cliente: "API client |
  **@orpc/client** contra **@crm/contract**, `credentials: 'include'`", y
  §10.3 hace de `apps/web/app/shared/vendor/` la única puerta a las librerías
  de terceros, de modo que el transporte vive en un único archivo
  (`apps/web/app/shared/vendor/orpc/client.ts`).
- El paquete `@crm/contract` (antes `@crm/types`) **declaraba los routers pero
  no los consumía nadie**: hasta 2026-12-08, `tasksContract`, `authContract` y
  `configContract` estaban importados por ningún archivo y solo se usaban sus
  schemas zod (`odd/tasks/prd-v5-backend-foundation.md`, S2).
- El API **no tenía servidor oRPC**. Servía las procedures con una tabla de
  despacho manual (`Map<key, procedure>`) en `apps/api/src/http/router.ts`,
  adoptada después de siete rondas fallidas con `RPCHandler`; el comentario de
  ese código lo dice literalmente: "Después de 7 rounds peleando con
  `RPCHandler` (que reportaba 'could not match' para paths correctos),
  decidimos bypasearlo y hacer dispatch manual con un `Map<key, procedure>`"
  (S1). La causa se reprodujo después (L6): **oRPC estaba exonerado**; el
  prefijo del mount va en `handle()`, no en el constructor del handler, y
  `oc.prefix`/`oc.route` son inertes para el matching RPC.
- `docs/PRD-v5.md` §12.3 agrega namespaces nuevos (projects y la reorganización
  de types/categories/time) y el cambio de nombre `schedules`/`time`; con
  namespaces nuevos, una tabla de despacho manual y schemas duplicados no
  escalan.
- El contrato ya era el lugar natural: `packages/contract/src/index.ts` declara
  en su cabecera que es "single source of truth for every entity, request, and
  response shape shared between apps/api (backend) and apps/web (the Nuxt
  frontend), plus any future client", y que "Never define a zod schema for an
  entity twice".

## Decisión

**El contrato va primero**: `@crm/contract` es la fuente única del wire
api↔web, y **oRPC es el transporte**.

En concreto:

1. `packages/contract` declara los schemas (zod) **y** los routers
   (`@orpc/contract`) de cada namespace. El API implementa las procedures
   contra ese contrato y el frontend importa los mismos schemas para tipar
   sus casos de uso y sus puertos. Un schema zod de una entidad no se declara
   dos veces.
2. `rootContract` (`packages/contract/src/index.ts`) es el router raíz, con
   **13 namespaces**: `auth`, `tasks`, `clients`, `incomes`, `expenses`,
   `accounts`, `transfers`, `schedules`, `config`, `types`, `categories`,
   `time` y `projects`. Sus claves son los segmentos que el frontend ya envía.
3. El servidor se construye **desde el contrato**:
   `implement(rootContract).$context<RpcContext>()` en
   `apps/api/src/http/rpc-server.ts`. "Una procedure que no está en el
   contrato no se puede servir, y un contrato que nadie sirve es código
   muerto."
4. El transporte es oRPC: `RPCHandler` con `prefix: "/rpc"` pasado en
   `handle()` (no en el constructor) y montado por el composition root sobre
   `/rpc/**` (`apps/api/src/http/composition-root.ts`).
5. El error mantiene su contrato plano (`{ defined, code, status, message }`)
   mediante un interceptor (`apiErrorEnvelopePlugin` en `rpc-server.ts`), sin
   cambiar lo que el frontend y las suites de integración ya leen.
6. **Consecuencia directa de esta decisión: dos endpoints legacy quedan fuera
   del contrato oRPC.** `tasks/types-for-form` y `tasks/categories-by-type`
   (`apps/api/src/http/router.ts`) no son procedures oRPC porque su wire no es
   oRPC: devuelven un **array JSON plano** (no la envoltura `{json: …}`) y
   leen la entrada del **query string**, no del body. El frontend los consume
   con un `fetch` crudo
   (`apps/web/app/shared/vendor/orpc/client.ts:callCategoriesByType`) y el
   router acepta las dos formas de URL (kebab y camelCase) para los dos.
   El tercer endpoint fuera del contrato es `/rpc/health`, que responde JSON
   plano (y hoy `{}`, porque serializa una promesa: deuda heredada, L11).

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| Tabla de despacho manual (`Map<key, procedure>`) en el router HTTP | Fue lo que el API tuvo entre `9b723e2` (2026-09-23) y `222ee30` (2026-12-08). El motivo del abandono está escrito: era el resultado de 7 rondas fallidas con `RPCHandler`, y la causa real se reprodujo después (L6). Con namespaces nuevos, la tabla no escalaba. |
| El wire como fuente de verdad cuando el contrato discrepa | En T2b "el contrato estaba equivocado en cuatro lugares y **ganó el wire**" (L10), porque el wire es lo que el frontend y las suites dependen: `tasks.move` responde `{ok}`, `types.remove` responde el tipo borrado, `config.listApps` responde `{id,name}` y `tasks.states.create` ignora `tast_order` (se relajó el contrato para que el wire no se moviera). |
| `oc.prefix("/auth")` en el contrato, o el prefijo en el constructor de `RPCHandler` | Reproducido en L6: `oc.prefix` nunca rompió el matching; la única configuración que produce "could not match" con un path correcto es el prefijo en el constructor. El prefijo va en `handle()`. |
| Dejar `@orpc/contract` sin declarar en `packages/contract` | Antes resolvía por hoisting (L9): "un latent break on any clean install". Hoy `packages/contract/package.json` declara `@orpc/contract` explícitamente. |
| Mover de una vez los dos endpoints legacy al contrato oRPC | No se hizo a propósito: "Moving them to the oRPC server would change their wire (the `{json: ...}` envelope) and would break the frontend, which this unit does not touch" (`packages/contract/src/index.ts`). Queda como follow-up, no como alternativa descartada. |

## Consecuencias

- **Good:**
  - El contrato dejó de ser código muerto: ahora es el que construye el
    servidor, así que una procedure sin contrato es imposible de servir y un
    contrato sin procedure se detecta.
  - **Una sola forma de cada entidad**: el frontend no re-declara las formas del
    wire. Ejemplo: `ProjectWire` y `ProjectStatus` se importan del contrato
    en `apps/web/app/shared/vendor/orpc/client.ts`, con el comentario "re-declaring
    them here would be a second source that drifts".
  - La validación de entrada y de salida la hace el mismo schema zod
    (`implement(rootContract)` valida el input y el output contra el contrato).
  - Un namespace nuevo es un slice vertical: contrato → procedures → casos de
    uso → repositorio → cliente (`odd/tasks/prd-v5-backend-foundation.md`, S7).
- **Bad:**
  - **Dos endpoints quedan fuera del contrato** y son puertas de atrás: no
    tienen la envoltura `{json: …}`, leen el query string, aceptan dos formas de
    URL y el frontend los llama con `fetch` crudo, es decir, con un cliente
    distinto al de oRPC.
  - `/rpc/health` responde `{}` (serializa una promesa) y el cliente oRPC no
    parsea la envoltura plana de error de la API, así que cae al status
    (L11, "pre-existing, not fixed").
  - La diferencia de wire entre "en el contrato" y "fuera del contrato" es
    invisible para quien lee el contrato: hay que leer también el router.
- **Follow-ups:**
  - Migrar `tasks/types-for-form` y `tasks/categories-by-type` al contrato
    implica cambiar su wire y tocar `apps/web`: trabajo no hecho, no decidido
    en contra.
  - `packages/contract/package.json` no expone `./time` (L15): el API importa
    los schemas del timer desde la raíz del paquete, porque el mapa de
    `exports` no puede ganar el entry `./time` sin tocar ese archivo.

## Features afectadas

auth, tasks, projects, clients, finance, time, schedules, config — todas: el
contrato cubre los 13 namespaces. `email` no tiene namespace propio: el envío
de emails no es un procedimiento del API.

## Open questions

- ¿Cuándo y quién migra los dos endpoints legacy (`tasks/types-for-form`,
  `tasks/categories-by-type`) al contrato oRPC? No hay registro de una fecha ni
  de un responsable (`owner: TBD`).
- ¿El API expone alguna forma de descubribilidad del contrato (OpenAPI,
  introspección) para clientes futuros? No hay nada en el código ni en
  `docs/PRD-v5.md` (`owner: TBD`).
- ¿La envoltura plana de error se mantiene como contrato público o se migra al
  `ORPCError` estándar? El interceptor actual lo preserva a propósito (L10)
  (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
