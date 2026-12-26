---
title: Time (timer) — modelo de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts
  - apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts
  - apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/timer-run-repository.ts
  - apps/api/src/domain/ports/timer-run-repository.ts
  - apps/api/src/domain/timers/errors.ts
  - apps/api/src/domain/timers/limits.ts
  - apps/api/src/application/timers/**
  - apps/web/app/domain/time/entities.ts
  - packages/contract/src/time/timer-contracts.ts
verified: 340e51f
status: current
---

# Modelo de datos

## Entidades

```mermaid
erDiagram
    "user" ||--o{ timer_run : "timr_user_id"
    task ||--o{ timer_run : "timr_task_id"
    types ||--o{ timer_run : "timr_type_id"
    categories ||--o{ timer_run : "timr_cate_id"
    client ||--o{ timer_run : "timr_clie_id"

    timer_run {
        uuid timr_id PK
        uuid timr_user_id FK
        string timr_title
        uuid timr_task_id
        uuid timr_clie_id
        uuid timr_type_id
        uuid timr_cate_id
        timestamptz timr_start
        timestamptz timr_end
        int timr_duration_seconds
        string timr_origin
        timestamptz timr_last_heartbeat
        timestamptz timr_created_at
        timestamptz timr_updated_at
        timestamptz timr_deleted_at
    }
    "user" {
        uuid user_id PK
    }
    task {
        uuid task_id PK
    }
    types {
        uuid type_id PK
    }
    categories {
        uuid cate_id PK
    }
    client {
        uuid clie_id PK
    }
```

La tabla es `timer_run`, creada por la migración
`apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts`. La
declaración de la tabla en el tipo de Kysely está en
`apps/api/src/infrastructure/kysely/database.ts:TimerRunTable`.

Sobre las relaciones del diagrama:

- La **única FK real** es `timr_user_id → "user"(user_id)`
  (`REFERENCES "user"(user_id)` en la migración `008`). La FK a `user` es la
  que se conservó a propósito.
- `timr_task_id`, `timr_clie_id`, `timr_type_id` y `timr_cate_id` **no son
  FK**. El encabezado de la migración `008_timer_runs.ts` explica por qué:
  la migración `002_tasks.ts` borra y recrea `task`, `client`, `types` y
  `categories`, así que una FK a esas tablas rompería ese test y dejaría
  colgada la tabla del timer. La integridad referencial de esos cuatro
  vínculos es responsabilidad de la aplicación.
- La relación con `types` es la que el módulo `time` de
  `types.type_modules` habilita: la migración
  `010b_type_modules_time.ts` renombra el módulo `schedules` a `time`, de
  modo que los tipos del timer son los que llevan `time` en
  `type_modules` (el seed crea el tipo "Evento" con ese módulo,
  `apps/api/src/infrastructure/kysely/user-seed-service.ts:83`).

El motivo de dejar esos cuatro vínculos sin FK está escrito en el
encabezado de la propia migración `008_timer_runs.ts`: la migración
`002_tasks.ts` borra y recrea `task`, `client`, `types` y `categories`, así
que una FK a esas tablas rompería ese test y dejaría la tabla del timer
colgada. No es una deducción: es una decisión documentada en el código.

## Diccionario de datos

### `timer_run`

Migraciones: `008_timer_runs.ts` (creación), `009_timer_run_unique_open_index.ts`
(el índice parcial, único).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `timr_id` | `UUID` PK | Identificador de la corrida | UUID generado por la base (`gen_random_uuid()`) | — | `KyselyTimerRunRepository.insert` |
| `timr_user_id` | `UUID` NOT NULL FK → `"user"(user_id)` | Dueño de la corrida; todas las queries filtran por él | — | — | `KyselyTimerRunRepository.insert` (`StartTimer.execute`) |
| `timr_title` | `TEXT` NOT NULL | Título de la corrida | 1–255 caracteres después de `trim` (`StartTimer.execute`; el contrato lo limita a 1–255 con `timerTitleSchema`) | — | `StartTimer.execute` |
| `timr_task_id` | `UUID` NULL | Tarea a la que se vincula la corrida | `null` = timer libre. Sin FK | — | `StartTimer.execute` |
| `timr_clie_id` | `UUID` NULL | Cliente de la corrida | `null` = sin cliente. Sin FK | — | `StartTimer.execute` |
| `timr_type_id` | `UUID` NULL | Tipo de la corrida | `null` = sin tipo. Sin FK | — | `StartTimer.execute` |
| `timr_cate_id` | `UUID` NULL | Categoría de la corrida | `null` = sin categoría. Sin FK | — | `StartTimer.execute` |
| `timr_start` | `TIMESTAMPTZ` NOT NULL | Instante de arranque | — | Instante (UTC en la base, `TIMESTAMPTZ`) | `StartTimer.execute` (`now()` del servidor) |
| `timr_end` | `TIMESTAMPTZ` NULL | Instante de cierre | `null` = la corrida está **abierta**. Es el único campo que define el estado | Instante | `KyselyTimerRunRepository.close` (`StopTimer.execute`, `StartTimer.execute`, `GetCurrentTimer.execute`) |
| `timr_duration_seconds` | `INTEGER` NULL | Duración de la corrida | `null` mientras está abierta. Se calcula al cerrar | **Segundos**, redondeados: `Math.round((end - start) / 1000)` (`KyselyTimerRunRepository.close`) | `KyselyTimerRunRepository.close` |
| `timr_origin` | `TEXT` NOT NULL DEFAULT `'manual'` | Cómo arrancó la corrida | `'manual'` o `'resumed'`, con `CHECK (timr_origin IN ('manual','resumed'))` en la base y `z.enum` en el contrato | — | `StartTimer.execute` (`input.origin ?? "manual"`) |
| `timr_last_heartbeat` | `TIMESTAMPTZ` NULL | Último latido recibido | `null` = la corrida nunca latió | Instante | `KyselyTimerRunRepository.heartbeat` (`HeartbeatTimer.execute`) |
| `timr_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Alta de la fila | — | Instante | Default de la base (el `insert` no lo escribe) |
| `timr_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Última modificación | — | Instante | `insert`, `close` y `heartbeat` escriben `new Date()` |
| `timr_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = viva. **Ninguna ruta del código lo escribe** (ver [hallazgos](states.md#hallazgos)) | Instante | Nadie |

### Índices

| Índice | Tipo | Definición | Para qué |
|---|---|---|---|
| `idx_timer_run_user_open` | **ÚNICO** parcial | `ON timer_run (timr_user_id) WHERE timr_end IS NULL AND timr_deleted_at IS NULL` | Garantiza "a lo sumo una corrida abierta por usuario" |
| `idx_timer_run_user_start` | Parcial | `ON timer_run (timr_user_id, timr_start DESC) WHERE timr_deleted_at IS NULL` | El listado del historial, que siempre ordena por `timr_start DESC` (`KyselyTimerRunRepository.list`) |

La migración `008_timer_runs.ts` creó `idx_timer_run_user_open` como índice
parcial **no único**, y la migración `009_timer_run_unique_open_index.ts`
lo borró y lo recreó como **único**. El motivo está en el encabezado de la
migración `009`: la regla de dominio "a lo sumo una corrida abierta por
usuario" no estaba garantizada por la base, y dos arranques concurrentes
(doble click, dos tabs, un retry) dejaban dos filas con `timr_end IS NULL`;
`GetCurrentTimer` auto-cerraba sólo una y la otra quedaba colgada para
siempre, sin `duration_seconds`, sesgando los totales. Antes de crear el
índice único, la migración `009` cierra los duplicados que ya existieran
(dejando abierta la más reciente), porque un índice único no se puede
crear sobre datos que lo violan.

## El índice único parcial y el error que produce

`idx_timer_run_user_open` es la **garantía de base** de la regla "una sola
corrida abierta por usuario". El flujo cuando se viola:

1. La base rechaza el `INSERT` con **SQLSTATE `23505`** (`unique_violation`)
   y el nombre del índice en el campo `constraint`.
2. El adapter lo traduce a error de dominio:
   `apps/api/src/infrastructure/kysely/timer-run-repository.ts:isUniqueViolation`
   comprueba `code === "23505"` y que el `constraint` contenga
   `"timer_run"`, y lanza `TimerAlreadyRunningError`
   (`apps/api/src/domain/timers/errors.ts`, `code = "TIMER_ALREADY_RUNNING"`).
   Si el `constraint` no contiene `"timer_run"`, la violación es de otro
   índice y **no** se traduce: sube el error crudo del driver.
3. `StartTimer.execute` captura ese error y **reintenta** hasta 3 veces
   (`apps/api/src/application/timers/start-timer.ts`, bucle
   `for (let attempt = 0; attempt < 3; attempt += 1)`). En cada reintento
   vuelve a cerrar la corrida que quedó abierta y a insertar la suya.
4. Si la carrera persiste después de los 3 intentos, el error sube al
   handler y el mapa de errores lo traduce a **HTTP 409 con
   `code: "TIMER_ALREADY_RUNNING"`**
   (`apps/api/src/http/error-mapping.ts:STATUS_BY_CODE`, y el contrato lo
   declara en `packages/contract/src/time/timer-contracts.ts:timerErrors`).

El índice no es la única defensa: `StartTimer.execute` toma antes un
**lock de usuario** con `pg_advisory_xact_lock(hashtextextended(userId, 0))`
dentro de la transacción (`KyselyTimerRunRepository.lockUserTimers`), que
serializa los arranques del mismo usuario. El índice único es la garantía
final: sin él, dos arranques simultáneos pueden dejar dos corridas
abiertas.

> Nota de units: `MAX_TIMER_MS` (el tope de 12 h del dominio) está
> expresado en **milisegundos** (`apps/api/src/domain/timers/limits.ts`:
> `12 * 60 * 60 * 1000`), mientras que `timr_duration_seconds` está en
> **segundos** y el wire lo declara como `timer_duration_seconds`
> (`z.number().int().nullable()`). El cálculo del cierre es
> `Math.round((end - start) / 1000)`.

## Zona horaria de los timestamps

- Las columnas de instante (`timr_start`, `timr_end`,
  `timr_last_heartbeat`, `timr_created_at`, `timr_updated_at`,
  `timr_deleted_at`) son `TIMESTAMPTZ`: la base guarda un **instante**, no
  una hora local. El instante lo decide siempre el servidor.
- El wire los transporta como `z.coerce.date()`
  (`packages/contract/src/time/timer-contracts.ts:timerRunSchema`), es
  decir ISO 8601 con offset; el frontend los parsea con
  `new Date(wire.timer_start)` (`apps/web/app/infrastructure/time/orpc-timer.ts:toTimerRun`).
- **El agrupamiento por día y por semana es del navegador, en hora local**:
  `startOfDay` y `startOfWeek` (`apps/web/app/domain/time/entities.ts`) usan
  `setHours(0,0,0,0)` y el lunes como inicio de semana sobre el `Date` del
  navegador. El texto que ve el usuario ("09:12 – 10:50", "28 jun") sale de
  `formatClock` y `formatDay`, que también leen en hora local.
- En cambio, los filtros de rango del servidor (`timer_from`, `timer_to` en
  `listTimerRunsInputSchema`) comparan `timr_start` contra instantes
  absolutos, no contra días locales.
- El filtro de rango del servidor es por **instante de arranque**
  (`KyselyTimerRunRepository.list`: `timr_start >= from`,
  `timr_start <= to`), no por solapamiento: una corrida que empezó antes
  del rango pero sigue abierta dentro de él no aparece en el resultado.
  El frontend, en cambio, **no usa** esos filtros: pide el historial sin
  rango (`listTimerRuns({ limit: 200 })`) y filtra en el navegador por
  `item.start >= from` (`apps/web/app/ui/views/time.vue:visibleRuns`).
  Los totales que sí solapan (`totalSeconds` en
  `apps/web/app/domain/time/entities.ts`) se calculan sobre la lista
  local.

## Reglas de dinero

No aplican: el módulo del timer no maneja importes, monedas ni saldos. El
módulo de finanzas vive aparte (feature `finance`).

## Retención

- No hay borrado de corridas: el contrato no declara un `time.remove` y
  ninguna ruta escribe `timr_deleted_at` (las queries sólo lo filtran con
  `timr_deleted_at IS NULL`). Las filas quedan en la base de forma
  indefinida.
- No hay ninguna tarea programada de purga, ni política de retención, ni
  respaldo/restauración en el código leído.
- `TBD (owner: producto)` — ¿cuánto tiempo se conservan las corridas del
  timer y quién las purga?
- `TBD (owner: producto)` — ¿el usuario debería poder borrar una corrida
  del historial?
