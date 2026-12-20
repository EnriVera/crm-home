---
title: Time (timer) — feature
owner: TBD
sources:
  - apps/web/app/ui/views/time.vue
  - apps/web/app/ui/molecules/timer-bar.vue
  - apps/web/app/ui/organisms/time-donut.vue
  - apps/web/app/ui/views/dashboard.vue
  - apps/web/app/shared/composables/use-timer.ts
  - apps/web/app/shared/composables/use-time-filters.ts
  - apps/web/app/machine/timer.ts
  - apps/web/app/domain/time/entities.ts
  - apps/web/app/infrastructure/time/orpc-timer.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/web/app/router/routes.ts
  - apps/api/src/http/time/timer-routes.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/timers/**
  - apps/api/src/domain/ports/timer-run-repository.ts
  - apps/api/src/domain/timers/**
  - apps/api/src/infrastructure/kysely/timer-run-repository.ts
  - apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts
  - apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts
  - apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - packages/contract/src/time/timer-contracts.ts
verified: 340e51f
status: current
---

# Time (timer)

## Qué hace

El **temporizador** del producto: registrar el tiempo que el usuario le
dedica a un trabajo y conservarlo como historial. La pantalla `/time`
(`apps/web/app/ui/views/time.vue`) tiene la barra de timer (arrancar y
parar), tres tarjetas de totales (hoy, esta semana, la tarea con más
horas), el gráfico de tiempo por tipo, el detalle por día con filtros y el
historial.

Casos de uso, uno por línea:

- Arrancar un timer con un título libre desde la barra
  (`apps/web/app/ui/views/time.vue:onStart`).
- Parar el timer que está corriendo (la barra emite `stop`).
- Consultar el timer abierto y su tiempo transcurrido
  (`time.current`).
- Mantener el timer vivo con un latido periódico mientras la pestaña está
  abierta (`time.heartbeat`).
- Consultar el historial con filtros y rango (`time.history`).
- Reanudar o reiniciar una corrida del historial (`time.start` con
  `timer_origin: "resumed"`).

El **reloj es del servidor**: el `start` de la corrida lo decide la API y
el frontend sólo recalcula el transcurrido contra ese `start`. Cerrar el
navegador no pierde el tiempo (`apps/web/app/domain/time/entities.ts:elapsedSeconds`,
`apps/api/src/application/timers/get-current-timer.ts:GetCurrentTimer.execute`).

> El namespace del wire es `time` (`/rpc/time/*`) y el módulo de los tipos
> en la base es `time` (`types.type_modules`, migración
> `010b_type_modules_time.ts`). `schedules` es otro contexto: las reglas
> recurrentes de cobro.

## Quién la usa

El usuario autenticado de la aplicación (un freelancer) en su navegador:
`apps/web/app/ui/views/time.vue` es la pantalla de la ruta `/time`
(`apps/web/app/router/routes.ts:62`, `meta.auth: true`). Toda la feature
está detrás de la sesión: los procedimientos oRPC resuelven el `userId`
desde la cookie (`apps/api/src/http/request-user.ts:requireUserId`) y el
repositorio filtra siempre por `timr_user_id`.

El mismo composable se usa en el **dashboard**, que muestra la tarjeta
"Timer activo" con la barra (`apps/web/app/ui/views/dashboard.vue:34`), de
modo que el reloj del dashboard no puede desviarse del de `/time`.

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    subgraph web["apps/web — Nuxt 4 (SPA)"]
        view["TimeView<br/>ui/views/time.vue"]
        bar["TimerBar<br/>ui/molecules/timer-bar.vue"]
        donut["TimeDonut<br/>ui/organisms/time-donut.vue"]
        comp["useTimer<br/>shared/composables/use-timer.ts"]
        filters["useTimeFilters<br/>shared/composables/use-time-filters.ts"]
        machine["timerMachine (xstate)<br/>machine/timer.ts"]
        dom["entities.ts<br/>domain/time/entities.ts"]
        adapt["orpc-timer.ts<br/>infrastructure/time/orpc-timer.ts"]
        orpcc["callTime<br/>shared/vendor/orpc/client.ts"]
    end
    subgraph api["apps/api — Nitro 3"]
        proc["createTimerProcedures<br/>http/time/timer-routes.ts"]
        uc["Casos de uso<br/>application/timers/*"]
        port["TimerRunRepository<br/>domain/ports/timer-run-repository.ts"]
        domapi["Límites y errores<br/>domain/timers/*"]
    end
    db[("PostgreSQL 17<br/>timer_run")]
    contract["@crm/contract<br/>time/timer-contracts.ts"]

    view --> bar
    view --> donut
    view --> comp
    view --> filters
    comp --> machine
    comp --> adapt
    adapt --> orpcc
    orpcc -->|"RPCLink: /rpc/time/*"| proc
    proc --> uc
    uc --> port
    uc --> domapi
    port --> db
    contract -.->|"zod: entrada y salida"| proc
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `TimeView` | Pantalla de `/time`: barra, tarjetas de totales, gráfico, detalle por día con filtros e historial con rango "hoy"/"semana"; y los dos caminos de arranque desde el historial (reanudar / reiniciar) | `apps/web/app/ui/views/time.vue` |
| `TimerBar` | Barra del timer: en reposo es un campo de texto libre con autocomplete de tareas; corriendo muestra título, chips de tipo y categoría, el reloj grande y el botón de parar | `apps/web/app/ui/molecules/timer-bar.vue` |
| `TimeDonut` | Gráfico de tiempo por tipo, en SVG propio (no depende de unovis) | `apps/web/app/ui/organisms/time-donut.vue` |
| `useTimer` | Estado de la pantalla: actor de XState, tick de 1 s, heartbeat de 60 s, `start` / `stop` / `sync` / `refreshHistory` y los totales (hoy, semana, corrida más larga); protege contra respuestas fuera de orden con un número de generación | `apps/web/app/shared/composables/use-timer.ts` |
| `useTimeFilters` | Catálogos que la pantalla necesita para nombre y filtros: tareas, tipos, categorías y clientes | `apps/web/app/shared/composables/use-time-filters.ts` |
| `timerMachine` | Máquina XState que refleja el estado del timer (`idle` / `running`) y recalcula el transcurrido contra el `start` del servidor; no es la fuente de verdad | `apps/web/app/machine/timer.ts` |
| `entities.ts` (dominio web) | Modelo de lectura en camelCase y funciones puras: `elapsedSeconds`, `totalSeconds`, `groupByType`, `filterRuns`, `groupByDay`, `longestRun` y los formateadores | `apps/web/app/domain/time/entities.ts` |
| `orpc-timer.ts` (adaptador web) | Único lugar que habla con la API sobre el timer: traduce snake_case ↔ camelCase y expone `current`, `start`, `stop`, `heartbeat` y `history` | `apps/web/app/infrastructure/time/orpc-timer.ts` |
| `callTime` | Puerta al cliente oRPC del namespace `time` (`["time", procedure]`) | `apps/web/app/shared/vendor/orpc/client.ts:794` |
| `createTimerProcedures` | Procedimientos oRPC del contexto `time`: `current`, `start`, `stop`, `heartbeat`, `history`; mapea la fila de dominio al wire y resuelve el `userId` de la sesión | `apps/api/src/http/time/timer-routes.ts` |
| Casos de uso | `StartTimer`, `StopTimer`, `HeartbeatTimer`, `GetCurrentTimer`, `ListTimerRuns` | `apps/api/src/application/timers/` |
| `TimerRunRepository` | Puerto del módulo: `lockUserTimers`, `findOpen`, `list`, `findById`, `insert`, `close`, `heartbeat` | `apps/api/src/domain/ports/timer-run-repository.ts` |
| Límites y errores de dominio | `MAX_TIMER_MS` (12 h) y `TimerAlreadyRunningError` | `apps/api/src/domain/timers/limits.ts`, `apps/api/src/domain/timers/errors.ts` |
| `KyselyTimerRunRepository` | Queries sobre `timer_run`: lock por usuario, corrida abierta, historial, cierre con duración calculada y latido; traduce la violación del índice único a error de dominio | `apps/api/src/infrastructure/kysely/timer-run-repository.ts` |
| Contrato | Schemas zod de entrada y salida del contexto `time` y mapa de errores declarados | `packages/contract/src/time/timer-contracts.ts` |

### Los cinco procedimientos del contexto `time`

El detalle de cada procedure (ruta, input y output) está en el
[contrato RPC generado](../../api/rpc-contract.md#time-5-procedures).

| Procedure | Qué hace | Caso de uso |
|---|---|---|
| `time.current` | La corrida abierta del usuario o `null`; de paso auto-cierra la que quedó abandonada | `GetCurrentTimer` |
| `time.start` | Abre una corrida nueva; cierra antes la que estuviera abierta | `StartTimer` |
| `time.stop` | Cierra la corrida abierta del usuario y devuelve la fila cerrada | `StopTimer` |
| `time.heartbeat` | Registra el latido de una corrida abierta | `HeartbeatTimer` |
| `time.history` | Historial del usuario con filtros (rango, tipo, categoría, tarea, búsqueda) | `ListTimerRuns` |

## Dependencias

**Usa** (otras features y entidades de las que depende):

- **Tasks** — la corrida puede apuntar a una tarea (`timer_run.timr_task_id`,
  **sin FK** a `task`: lo dice el encabezado de
  `apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts`). La
  barra del timer ofrece como autocomplete los títulos de las tareas del
  usuario (`apps/web/app/shared/composables/use-time-filters.ts:load`).
- **Config (types / categories)** — los tipos y las categorías que
  clasifican una corrida. Los tipos tienen el módulo `time` en
  `types.type_modules` (migración `010b_type_modules_time.ts`), pero la
  pantalla **no filtra por módulo** (ver [hallazgos](states.md#hallazgos)).
- **Clients** — `timer_run.timr_clie_id` apunta al cliente **sin FK**
  (migración `008_timer_runs.ts`); la pantalla muestra su nombre.
- **Auth** — toda la feature está detrás de la sesión
  (`apps/api/src/http/request-user.ts:requireUserId`).

**Usada por**:

- **Dashboard** — tarjeta "Timer activo" y "actividad reciente" con el
  historial del timer (`apps/web/app/ui/views/dashboard.vue`).

## Ver también

- [Datos](data.md) — modelo de datos, diccionario y el índice único
  parcial de "una sola corrida abierta por usuario".
- [Estados](states.md) — el ciclo de vida de una corrida, el papel del
  heartbeat y los hallazgos.
- [Flujos](flows.md) — arrancar, latir, parar, reanudar y la carrera del
  arranque concurrente.
- [Contrato RPC](../../api/rpc-contract.md#time-5-procedures) — el
  namespace `time` del wire.
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) ·
  [Autenticación](../../security/auth.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Tasks](../tasks/README.md) · [Clients](../clients/README.md).
