---
title: 0001 — Nitro 3 con preset bun y un único handler catch-all
owner: TBD
sources:
  - apps/api/nitro.config.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/routes.ts
  - apps/api/src/http/router.ts
  - apps/api/plugins/close-composition-root.ts
  - apps/api/package.json
  - package.json
  - openspec/changes/archive/2026-09-08-monorepo-scaffold/design.md
verified: 340e51f
status: current
---

# 0001. Nitro 3 con preset bun y un único handler catch-all

- **Status:** accepted
- **Date:** 2026-09-05 (commit `a5fd6ed`, "feat(api): scaffold de @crm/api con clean architecture, health y OTel no-op", que registra el resultado del spike D3)
- **Deciders:** owner del proyecto, mediante las decisiones D3, D4 y D5 del change `openspec/changes/archive/2026-09-08-monorepo-scaffold`. No hay registro de quién aprueba ni de la fecha de aprobación: TBD (owner: …).
- **Affects:** el contenedor `apps/api` completo — todas las features: auth, tasks, projects, clients, finance, time, schedules, config, email.

## Contexto

- El backend es un monolito-monorepo (turborepo) con `apps/api` como única
  fuente de verdad del dato (PRD-v4 §11: "nitro, h3, orpc, kysely, PostgreSQL,
  bun"). El runtime y el package manager son bun (`package.json` raíz:
  `"packageManager": "bun@1.4.0"`).
- La decisión **D3** del change `monorepo-scaffold` exigía un *spike* acotado
  (≤ 30 min) para elegir entre **nitro v3** y **nitro v2**, con preset/runtime
  bun, y fijaba cuatro criterios de aceptación: el dev server arranca bajo
  bun; `GET /health` responde 200; el handler oRPC (fetch/h3) se monta; y
  `nitro build` produce un `.output/` ejecutable con bun. D3 además definía un
  *fallback* explícito: si algo fallaba, pinear nitro v2 (línea 2.x) con la
  misma estructura `src/`, porque oRPC soporta fetch/h3 en ambas líneas y el
  fallback "no cambia contratos ni puertos".
- La decisión **D4** fijó la estructura de `apps/api` (clean architecture de
  4 capas con la frontera auditable por path) y scarcó que
  `src/http/composition-root.ts` fuera el **único wiring**: "nitro.config +
  entry delegan en ese handler".
- La decisión **D5** fijó que `GET /health` existiera **dos veces** — como ruta
  h3 y como procedimiento oRPC — delegando las dos en el mismo caso de uso
  `GetHealth`, sin duplicar lógica.
- El resultado del spike quedó escrito en el mensaje del commit `a5fd6ed`:
  "Spike D3 (nitro v3 + bun): SUPERADO, sin fallback a v2", con nitro **3.0.0**
  pineado (hoy `apps/api/package.json` → `"nitro": "3.0.0"`) y una nota
  operativa: hizo falta `bunfig.toml` con `install.linker=hoisted` porque el
  linker isolated de bun impedía resolver las dependencias del bundle de dev
  de nitro.
- El código actual mantiene esa forma: `apps/api/nitro.config.ts` declara
  `preset: "bun"` y **un solo handler**,
  `{ route: "/**", handler: "./src/http/composition-root.ts" }`, con el
  comentario `D3` que describe tanto el runtime como la ausencia de `tasks` y
  `scheduledTasks`.

## Decisión

El API corre sobre **nitro v3.0.0 con preset bun** y su entry point es **un
único handler catch-all** que delega en el composition root.

En concreto:

1. `apps/api/nitro.config.ts` declara `preset: "bun"` y
   `handlers: [{ route: "/**", handler: "./src/http/composition-root.ts" }]`.
   No hay una entrada de ruteo por feature: la superficie HTTP no se declara en
   la configuración, se declara en código.
2. Todo el wiring vive en `createCompositionRoot`
   (`apps/api/src/http/composition-root.ts`): telemetría, base de datos,
   repositorios, casos de uso, CORS, `GET /health`, el router oRPC en
   `/rpc/**` y el webhook de SES.
3. Las rutas se montan sobre **una sola instancia de h3** (`new H3()`):
   `app.get("/health", …)`, `app.all("/rpc/**", …)` y, solo si existe
   `SES_EVENTS_TOPIC_ARN`, `app.post("/webhooks/ses", …)`.
4. El root del proceso es **único** y vive en `globalThis`
   (`ensureProcessRoot`), porque el plugin de nitro y el handler pueden quedar
   en instancias distintas del módulo y los dos tienen que cerrar el mismo
   sender de email y el mismo pool de Postgres.
5. El root **no se arma al importar el módulo**: "importar no abre un pool de
   Postgres". Lo arman el plugin de nitro (`apps/api/plugins/close-composition-root.ts`)
   y el handler, al llegar la primera petición.
6. La superficie HTTP de CORS se resuelve con una allowlist de orígenes
   (`WEB_ORIGINS`, default `http://localhost:5175`), nunca `*`, porque el
   cliente oRPC manda `credentials: "include"`.

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| nitro v2 (línea 2.x) con preset bun | Fallback documentado en D3 con los mismos criterios de aceptación. El spike lo descartó: el commit `a5fd6ed` registra "SUPERADO, sin fallback a v2" y el pin es nitro 3.0.0 (`apps/api/package.json`). |
| Una entrada de `handlers[]` por ruta (una por feature) | No hay registro de una discusión explícita en el repo; el código solo documenta el resultado ("El único handler es el composition root", `apps/api/nitro.config.ts`). > Inferred: un catch-all único evita que cada feature agregue una entrada de ruteo en la configuración y concentra el contrato de montaje en un solo archivo. |
| Tabla de despacho manual de procedures en el router HTTP | Existió entre 2026-09-23 (`9b723e2`, "feat(api): http rpc layer manual dispatch + orpc-bridge") y 2026-12-08 (`222ee30`), y murió cuando el servidor oRPC real la reemplazó. Su historia está documentada en `odd/tasks/prd-v5-backend-foundation.md` (S1, L10). Ver ADR 0003. |
| Armar el root del proceso al importar el módulo | Descartado por el propio código: `ensureProcessRoot` documenta que importarlo abriría un pool de Postgres en cualquier proceso que importe el módulo (y el plugin de nitro lo dice igual). |
| Instalar la superficie HTTP desde `nitro.config.ts` (rutas de nitro) | No hay registro de una discusión; el código solo la documenta. > Inferred: con una superficie compuesta (health + RPC + webhook) y un CORS con allowlist, escribirla en TypeScript deja el montaje testeable sin levantar el runtime de nitro. |

## Consecuencias

- **Good:**
  - Hay **un solo punto de wiring**: `createCompositionRoot` es el único lugar
    donde se construyen repositorios y casos de uso, y por eso el test de
    smoke (`apps/api/src/http/router.test.ts`, decisión **D10**) puede ejercitar
    la app entera sin DOM, sin red y sin base.
  - `GET /health` **no toca la base** (`StaticHealthRepository`), así que el
    liveness probe responde 200 aunque Postgres no esté levantado; y expone
    además las últimas cifras de la cola de emails, que viven en memoria
    (`healthPayload`).
  - El **cierre ordenado** está en un solo lugar: `closeProcessResources` y
    `installShutdownHandlers` (plugin de nitro) sueltan el barrido, el sender y
    el pool, con un timeout de 5 s (`SHUTDOWN_TIMEOUT_MS`) para que el proceso
    termine igual.
  - El proceso tiene **un solo sender de email y un solo pool de Postgres**,
    que es el requisito S2 de `odd/tasks/email-queue-ses.md`.
- **Bad:**
  - `apps/api/src/http/composition-root.ts` tiene **113 sentencias `import` y
    968 líneas**: cada feature nueva suma su caso de uso, su repositorio y su
    procedure en ese archivo. El montaje no está partido por dominio.
  - La configuración de nitro es mínima (`compatibilityDate`, `preset`,
    `handlers`): la superficie HTTP real —CORS, `GET /health`, `/rpc/**`,
    `/webhooks/ses` y el 503 sin base— vive en el código y no se ve desde la
    configuración.
  - Sin `tasks` ni `scheduledTasks` de nitro, **todo lo periódico tiene que
    vivir dentro del proceso** (ver ADR 0006).
  - El arranque de nitro y la primera petición dependen del mismo root global:
    si el plugin y el handler quedaran en módulos distintos sin el registro de
    `globalThis`, habría dos senders y dos pools.
- **Follow-ups:**
  - La allowlist de CORS de producción está pendiente: el propio comentario de
    `createCompositionRoot` dice "En producción, reemplazar los origins por una
    allowlist revisada".

## Features afectadas

auth, tasks, projects, clients, finance, time, schedules, config, email — todas:
el composition root es el punto de montaje de todas.

## Open questions

- Fecha y responsable de la aprobación original de D3/D4/D5: no hay registro
  (`owner: TBD`).
- Allowlist de CORS de producción: el código deja el default de desarrollo
  (`http://localhost:5175`) (`owner: TBD`).
- ¿El `bunfig.toml` con `install.linker=hoisted` sigue siendo necesario con la
  versión actual de bun (1.4.0)? El spike lo detectó en 2026-09-05 y no hay
  registro de una re-verificación (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
