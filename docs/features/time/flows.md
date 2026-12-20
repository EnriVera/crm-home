---
title: Time (timer) — flujos
owner: TBD
sources:
  - apps/web/app/ui/views/time.vue
  - apps/web/app/ui/molecules/timer-bar.vue
  - apps/web/app/shared/composables/use-timer.ts
  - apps/web/app/machine/timer.ts
  - apps/web/app/infrastructure/time/orpc-timer.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/time/timer-routes.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/timers/**
  - apps/api/src/domain/ports/timer-run-repository.ts
  - apps/api/src/domain/timers/errors.ts
  - apps/api/src/domain/timers/limits.ts
  - apps/api/src/infrastructure/kysely/timer-run-repository.ts
  - packages/contract/src/time/timer-contracts.ts
verified: 340e51f
status: current
---

# Flujos

El transporte es oRPC: el cliente llama `POST /rpc/time/<procedimiento>` con
el cuerpo `{ json: <input> }` (`apps/web/app/shared/vendor/orpc/client.ts:callTime`
y `RPC_PREFIX` en `apps/api/src/http/rpc-server.ts`). Los cinco procedimientos
del namespace `time` y sus errores declarados están en el
[contrato RPC generado](../../api/rpc-contract.md#time-5-procedures).

Errores comunes a todos los flujos (no se repiten en cada diagrama):

| Situación | Status | `code` | Dónde se decide |
|---|---|---|---|
| Sin sesión | 401 | `UNAUTHORIZED` | `apps/api/src/http/request-user.ts:requireUserId` → `apps/api/src/http/error-mapping.ts:STATUS_BY_CODE` |
| Input que no pasa el schema (incluye `timer_title` vacío o de más de 255 caracteres) | 400 | `VALIDATION_ERROR` | El `BAD_REQUEST` del framework se renombra en `apps/api/src/http/rpc-server.ts:toApiError`; el schema es `packages/contract/src/time/timer-contracts.ts:timerTitleSchema` |
| Título con sólo espacios (el schema lo acepta, el dominio no) | 400 | `INVALID_TIMER_INPUT` | `apps/api/src/application/timers/start-timer.ts:StartTimer.execute` (hace `trim` y exige 1–255) |
| La corrida no existe o no es del usuario | 404 | `TIMER_NOT_FOUND` | `apps/api/src/application/timers/errors.ts:TimerNotFound` |
| El índice único rechaza el insert después de 3 intentos | 409 | `TIMER_ALREADY_RUNNING` | `apps/api/src/domain/timers/errors.ts:TimerAlreadyRunningError` |

## Arrancar un timer

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant B as TimerBar
    participant V as TimeView
    participant C as useTimer
    participant M as timerMachine
    participant A as orpc-timer.ts
    participant R as oRPC time.start
    participant UC as StartTimer
    participant DB as PostgreSQL

    U->>B: escribe el título y pulsa play
    B->>V: emit start {title}
    V->>C: start({title})
    C->>C: ++syncGeneration (invalida los sync en vuelo)
    C->>A: startTimer({..., timer_origin: "manual"})
    A->>R: POST /rpc/time/start {json: {...}}
    R->>R: requireUserId(context)
    alt sin sesión
        R-->>A: 401 UNAUTHORIZED
    else con sesión
        R->>UC: execute({userId, title, taskId, clientId, typeId, categoryId, origin})
        UC->>UC: trim + título 1-255
        UC->>DB: BEGIN (transactionManager.run)
        UC->>DB: pg_advisory_xact_lock(hashtextextended(userId, 0))
        UC->>DB: SELECT corrida abierta del usuario
        opt había una corrida abierta
            UC->>DB: UPDATE timer_run SET end, duration_seconds (end ≤ start + 12 h)
        end
        UC->>DB: INSERT timer_run (start = now del servidor, origin)
        alt el índice único rechaza el insert (23505)
            DB-->>UC: unique_violation
            UC->>DB: ROLLBACK
            UC->>UC: reintenta (hasta 3 intentos)
        else insert correcto
            DB-->>UC: fila
            UC->>DB: COMMIT
            UC-->>R: TimerRunRow
            R-->>A: 200 timer_* (snake_case)
            A-->>C: TimerRun (camelCase)
            C->>M: START {run, now}
            C->>C: startTicking() (1 s) + startHeartbeat(run.id) (60 s)
            C->>C: refreshHistory()
            C-->>V: TimerRun
        end
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión | `requireUserId` | 401 `UNAUTHORIZED` | `apps/web/app/ui/views/time.vue:onStart` captura la excepción y pone `time.startError` ("No pudimos arrancar el timer.") |
| Título vacío | La barra no emite `start` si el texto está vacío (`timer-bar.vue:onStart`) | — | El botón de play queda deshabilitado |
| Título vacío o de más de 255 caracteres (por API) | El contrato (`timerTitleSchema`, `min(1)` / `max(255)`) | 400 `VALIDATION_ERROR` | Ídem |
| Título con sólo espacios (por API) | `StartTimer.execute` | 400 `INVALID_TIMER_INPUT` | Ídem |
| Carrera de dos arranques simultáneos que no se resuelven en 3 intentos | `StartTimer.execute` | 409 `TIMER_ALREADY_RUNNING` | Ídem (el mensaje es genérico: no distingue el 409) |

Observaciones:

- **Arrancar con un timer corriendo no es un error**: es el comportamiento
  pedido. `StartTimer.execute` cierra la corrida abierta del usuario
  (con su duración) antes de insertar la nueva, y por eso el estado
  "abierto" es único. El frontend, al recibir el `START` con la corrida
  nueva, la **adopta**: la máquina XState tiene una transición `START`
  dentro de `running` que reemplaza la corrida (`apps/web/app/machine/timer.ts`).
- El `start` que se guarda es **del servidor** (`StartTimer.execute` usa
  `now()`), no del navegador: por eso recargar la página no pierde el
  tiempo.

## Arrancar con un timer ya abierto

**No es un camino de falla**: es el comportamiento pedido. El servidor
acepta el arranque, **cierra** la corrida abierta del usuario (con su
duración) y abre la nueva, todo dentro de la misma transacción
(`StartTimer.execute`, ver el diagrama de arriba). El frontend no hace nada
especial: cuando el `START` vuelve con la corrida nueva, la máquina XState
la **adopta** (transición `START` dentro de `running`,
`apps/web/app/machine/timer.ts`).

Lo que sí puede fallar es el **arranque concurrente** (doble click, dos
tabs): ese es el camino de la sección siguiente.

## El heartbeat periódico

```mermaid
sequenceDiagram
    autonumber
    participant C as useTimer
    participant M as timerMachine
    participant A as orpc-timer.ts
    participant R as oRPC time.heartbeat
    participant UC as HeartbeatTimer
    participant DB as PostgreSQL

    loop cada 60 s mientras la corrida está abierta
        C->>A: heartbeatTimer(timerId)
        A->>R: POST /rpc/time/heartbeat {json: {timer_id}}
        R->>UC: execute({userId, timerId})
        UC->>DB: SELECT la corrida por id y usuario
        alt la corrida no existe o no es del usuario
            UC-->>R: TimerNotFound
            R-->>A: 404 TIMER_NOT_FOUND
        else la corrida ya está cerrada
            UC-->>R: la fila cerrada, sin tocarla
            R-->>A: 200 timer_*
        else la corrida está abierta
            UC->>DB: UPDATE timer_run SET last_heartbeat = now() del servidor
            DB-->>UC: fila
            UC-->>R: TimerRunRow
            R-->>A: 200 timer_*
        end
        A-->>C: TimerRun
    end
```

Observaciones:

- El heartbeat **no toca la máquina XState**: la respuesta se ignora
  (`apps/web/app/shared/composables/use-timer.ts:startHeartbeat`). El
  estado de la UI no cambia con el latido.
- Un heartbeat fallido **no detiene el timer**: el error se traga en el
  `catch` de `startHeartbeat` ("un heartbeat fallido no detiene el timer:
  el servidor sigue corriendo"). La corrida sigue abierta en el servidor y
  el navegador sigue contando.
- El contrato del heartbeat **sólo lleva `timer_id`**
  (`packages/contract/src/time/timer-contracts.ts:heartbeatTimerInputSchema`):
  el cliente no puede declarar el reloj de su corrida, así que no puede
  alargar su propia vida ni falsear el abandono por 12 h. El instante lo
  decide el servidor (`HeartbeatTimer.execute`).

## Parar el timer

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant B as TimerBar
    participant V as TimeView
    participant C as useTimer
    participant M as timerMachine
    participant A as orpc-timer.ts
    participant R as oRPC time.stop
    participant UC as StopTimer
    participant DB as PostgreSQL

    U->>B: pulsa stop
    B->>V: emit stop
    V->>C: stop()
    C->>C: ++syncGeneration (invalida los sync en vuelo)
    C->>A: stopTimer(run.id)
    A->>R: POST /rpc/time/stop {json: {timer_id}}
    R->>UC: execute({userId, timerId})
    UC->>DB: SELECT la corrida abierta del usuario
    alt hay una corrida abierta
        UC->>DB: UPDATE timer_run SET end = min(now, start + 12 h), duration_seconds
        DB-->>UC: fila cerrada
        UC-->>R: TimerRunRow
        R-->>A: 200 timer_*
        A-->>C: TimerRun
        C->>M: STOPPED {run}
        M->>M: idle + clearRun
        C->>C: stopTicking() + stopHeartbeat()
        C->>C: readServerState() (re-sincroniza)
        C->>A: current + history
        A->>R: POST /rpc/time/current y /rpc/time/history
        R-->>A: 200
        A-->>C: estado del servidor
        C->>M: SYNC {run: null}
        M->>M: idle
    else no hay ninguna corrida abierta
        UC->>DB: SELECT la corrida por id
        alt la corrida existe
            UC-->>R: la fila tal cual (sin cerrar)
            R-->>A: 200 timer_*
        else la corrida no existe
            UC-->>R: TimerNotFound
            R-->>A: 404 TIMER_NOT_FOUND
        end
    end
```

Observaciones:

- **Parar es parar el timer del usuario**, no el que el navegador tiene
  espejado: `StopTimer.execute` cierra **la corrida abierta del usuario**,
  y el `timer_id` recibido es sólo informativo. Si el navegador está
  desfasado (otra pestaña, otro cliente, dos arranques solapados), parar
  tiene que parar el timer que está corriendo de verdad.
- Por eso, después de parar, el cliente **re-sincroniza** contra
  `time.current` en vez de confiar en su espejo local
  (`apps/web/app/shared/composables/use-timer.ts:stop`).
- `stop` es idempotente en la práctica: si no hay corrida abierta pero la
  que nombra el `timer_id` existe, la devuelve tal cual, sin cerrarla.
- El `end` no pasa de `start + 12 h`: una corrida abandonada factura como
  máximo el límite.

## Reanudar una corrida del historial

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant V as TimeView
    participant C as useTimer
    participant M as timerMachine
    participant A as orpc-timer.ts
    participant R as oRPC time.start
    participant UC as StartTimer
    participant DB as PostgreSQL

    U->>V: pulsa "Reanudar" (o "Reiniciar") en una fila del historial
    V->>V: startRun(item, {taskId, ...}) con origin "resumed"
    V->>C: start({title, taskId, clientId, typeId, categoryId, origin: "resumed"})
    C->>A: startTimer({... origin: "resumed"})
    A->>R: POST /rpc/time/start {json: {... timer_origin: "resumed"}}
    R->>UC: execute({userId, ..., origin: "resumed"})
    UC->>DB: BEGIN
    UC->>DB: lock del usuario
    opt había una corrida abierta
        UC->>DB: UPDATE timer_run SET end, duration_seconds
    end
    UC->>DB: INSERT timer_run (origin = "resumed")
    UC->>DB: COMMIT
    UC-->>R: TimerRunRow
    R-->>A: 200 timer_*
    A-->>C: TimerRun
    C->>M: START {run, now}
    M->>M: running: la acción setRun reemplaza la corrida anterior
    C->>C: startTicking() + startHeartbeat()
    C->>C: refreshHistory()
```

Observaciones:

- **Reanudar y reiniciar arrancan una corrida nueva, no reabren la
  anterior.** La fila del historial no se toca: sigue cerrada y donde
  estaba. La nueva es una fila distinta, con `origin = 'resumed'`.
  `apps/web/app/ui/views/time.vue:onResume` copia el título y la tarea;
  `onRestart` copia además cliente, tipo y categoría.
- La máquina XState tiene que **reemplazar** la corrida en el estado
  `running`: por eso existe la transición `START` dentro de `running`
  (`apps/web/app/machine/timer.ts`), que el propio archivo explica (sin
  ella la barra seguía mostrando la corrida ya cerrada, con el reloj
  corriendo y sin forma de pararla).
- La corrida reanudada no queda **ligada** a la que continúa: no hay
  columna ni FK que las relacione (ver [hallazgos](states.md#hallazgos)).

## La carrera: dos arranques simultáneos

Este es el único camino en el que "arrancar un timer" falla. No es el caso
de "ya había uno abierto" (eso se resuelve cerrando el anterior), sino el
de dos arranques **a la vez** (doble click, dos tabs).

```mermaid
sequenceDiagram
    autonumber
    participant C1 as Request 1
    participant C2 as Request 2
    participant UC as StartTimer
    participant DB as PostgreSQL

    C1->>UC: start
    C2->>UC: start
    UC->>DB: BEGIN + pg_advisory_xact_lock (request 1)
    Note over UC,DB: el request 2 espera al lock del request 1
    UC->>DB: SELECT corrida abierta
    UC->>DB: INSERT timer_run (request 1)
    DB-->>UC: fila
    UC->>DB: COMMIT (libera el lock)
    UC->>DB: BEGIN + pg_advisory_xact_lock (request 2)
    UC->>DB: SELECT corrida abierta
    Note over UC: ve la del request 1 y la cierra antes de insertar
    UC->>DB: INSERT timer_run (request 2)
    alt el índice único rechaza el insert (23505)
        DB-->>UC: unique_violation (idx_timer_run_user_open)
        UC->>DB: ROLLBACK
        UC->>UC: TimerAlreadyRunningError → reintenta (hasta 3 intentos)
    else insert correcto
        DB-->>UC: fila
        UC->>DB: COMMIT
    end
```

Observaciones:

- El **lock de usuario** (`pg_advisory_xact_lock`) serializa los arranques
  del mismo usuario: el segundo request espera a que el primero termine su
  transacción, ve la corrida que quedó abierta y la cierra antes de
  insertar la suya. El resultado es el mismo que con arranques secuenciales
  (gana el último).
- El índice único parcial `idx_timer_run_user_open` es la garantía final
  de "una sola corrida abierta por usuario" (ver
  [datos](data.md#el-índice-único-parcial-y-el-error-que-produce)); el
  `23505` es el camino residual cuando el insert choca con una corrida
  abierta.
- El usuario no ve un 500 por un doble click: el caso de uso reintenta y sólo
  propaga `TIMER_ALREADY_RUNNING` (409) si la carrera persiste después de los
  3 intentos.

## Volver a la pantalla con una corrida abandonada

```mermaid
sequenceDiagram
    autonumber
    participant V as TimeView
    participant C as useTimer
    participant M as timerMachine
    participant A as orpc-timer.ts
    participant R as oRPC time.current
    participant UC as GetCurrentTimer
    participant DB as PostgreSQL

    V->>C: sync() (al abrir la pantalla)
    C->>A: getCurrentTimer() + listTimerRuns({limit: 200})
    A->>R: POST /rpc/time/current
    R->>UC: execute({userId})
    UC->>DB: SELECT la corrida abierta
    alt no hay corrida abierta
        UC-->>R: null
        R-->>A: 200 null
        A-->>C: null
        C->>M: SYNC {run: null}
        M->>M: idle
    else la corrida tiene un latido reciente (≤ 12 h)
        UC-->>R: la fila abierta
        R-->>A: 200 timer_*
        A-->>C: TimerRun
        C->>M: SYNC {run}
        M->>M: running + elapsed desde el start del servidor
        C->>C: startTicking() + startHeartbeat()
    else la corrida está abandonada (latido de hace más de 12 h)
        UC->>DB: UPDATE timer_run SET end = last_heartbeat, duration_seconds
        UC-->>R: la fila YA CERRADA
        R-->>A: 200 timer_* (con end)
        A-->>C: TimerRun
        C->>M: SYNC {run}
        M->>M: running (el reloj queda congelado en duration_seconds)
    end
```

Observaciones:

- El tiempo no se pierde: el `start` es del servidor, así que el
  transcurrido se recalcula desde ahí
  (`apps/web/app/domain/time/entities.ts:elapsedSeconds`).
- El auto-cierre **no es una tarea programada**: ocurre dentro de
  `GetCurrentTimer.execute`, es decir, sólo cuando alguien llama a
  `time.current` (ver [hallazgos](states.md#hallazgos)).
- La respuesta de `time.current` en el caso de auto-cierre es una corrida
  **ya cerrada**, y el frontend la trata como "corriendo": la UI muestra
  un timer corriendo con el reloj congelado hasta el siguiente `sync`
  (ver [hallazgos](states.md#hallazgos)).

## Ver también

- [README](README.md) · [Datos](data.md) · [Estados](states.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Autenticación](../../security/auth.md).
