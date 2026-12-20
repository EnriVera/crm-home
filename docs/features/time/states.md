---
title: Time (timer) — estados
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts
  - apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts
  - apps/api/src/infrastructure/kysely/timer-run-repository.ts
  - apps/api/src/domain/ports/timer-run-repository.ts
  - apps/api/src/domain/timers/errors.ts
  - apps/api/src/domain/timers/limits.ts
  - apps/api/src/application/timers/start-timer.ts
  - apps/api/src/application/timers/stop-timer.ts
  - apps/api/src/application/timers/heartbeat-timer.ts
  - apps/api/src/application/timers/get-current-timer.ts
  - apps/api/src/application/timers/list-timer-runs.ts
  - apps/api/src/application/timers/errors.ts
  - apps/web/app/machine/timer.ts
  - apps/web/app/shared/composables/use-timer.ts
  - apps/web/app/domain/time/entities.ts
  - packages/contract/src/time/timer-contracts.ts
verified: 340e51f
status: current
---

# Estados

## La corrida (`timer_run`) no tiene columna de estado

El estado de una corrida es **derivado**: la fila está **abierta** mientras
`timr_end IS NULL` y **cerrada** cuando `timr_end` tiene valor. No hay
ninguna columna `status` ni `state` en `timer_run`
(`apps/api/src/infrastructure/kysely/database.ts:TimerRunTable`), y
`timr_duration_seconds` es `NULL` mientras la corrida está abierta: se
calcula al cerrar (`apps/api/src/infrastructure/kysely/timer-run-repository.ts:close`).

`timr_origin` (`'manual'` | `'resumed'`) **no es un estado**: es la marca de
cómo arrancó la corrida, y se escribe una sola vez, en el `INSERT`
(`apps/api/src/application/timers/start-timer.ts:StartTimer.execute`,
`origin: input.origin ?? "manual"`).

## Ciclo de vida de una corrida

```mermaid
stateDiagram-v2
    [*] --> Abierta : start (origin manual o resumed)
    Abierta --> Abierta : heartbeat (sólo actualiza last_heartbeat)
    Abierta --> Cerrada : stop (StopTimer.execute)
    Abierta --> Cerrada : auto-cierre 12 h (GetCurrentTimer.execute)
    Abierta --> Cerrada : arranque de otra corrida (StartTimer.execute)
    Cerrada --> [*]
```

`timr_origin` (`'manual'` | `'resumed'`) va en la **transición de
nacimiento**: la corrida nace con `manual` cuando el usuario la arranca desde
la barra y con `resumed` cuando la arranca desde el historial. Después no
cambia: no hay ningún `UPDATE` que toque `timr_origin`
(`KyselyTimerRunRepository.insert` y `.close`/`.heartbeat` no lo escriben).

| Desde | Hacia | Disparador | Guardia | Código |
|---|---|---|---|---|
| — | Abierta | `time.start` (manual o reanudado) | El título tiene 1–255 caracteres tras `trim`; el usuario tiene sesión; **a lo sumo una corrida abierta** (índice único parcial + lock de usuario) | `apps/api/src/application/timers/start-timer.ts:StartTimer.execute` → `KyselyTimerRunRepository.insert` |
| Abierta | Abierta (sólo cambia `timr_last_heartbeat`) | `time.heartbeat` | La corrida existe y es del usuario; si ya estaba cerrada, el caso de uso la devuelve sin tocarla | `apps/api/src/application/timers/heartbeat-timer.ts:HeartbeatTimer.execute` → `KyselyTimerRunRepository.heartbeat` |
| Abierta | Cerrada | `time.stop` | Se cierra **la corrida abierta del usuario**, no la que nombra el `timer_id` recibido; el `end` no pasa de `start + 12 h` | `apps/api/src/application/timers/stop-timer.ts:StopTimer.execute` → `KyselyTimerRunRepository.close` |
| Abierta | Cerrada | `time.current` (auto-cierre) | La corrida lleva más de 12 h sin latido: se cierra **en su último latido**; si nunca latió, se cierra en `start + 12 h` | `apps/api/src/application/timers/get-current-timer.ts:GetCurrentTimer.execute` → `KyselyTimerRunRepository.close` |
| Abierta | Cerrada | `time.start` de otra corrida | Al arrancar, la corrida abierta del usuario se cierra antes de insertar la nueva; el `end` no pasa de `start + 12 h` | `apps/api/src/application/timers/start-timer.ts:StartTimer.execute` → `KyselyTimerRunRepository.close` |
| Cerrada | (ninguna) | — | No hay código que reabra una corrida: no existe `time.remove` ni `time.update` en el contrato | — |

Cerrada es **terminal**. El `UPDATE` de `close` lleva la guarda
`where timr_end is null` (`KyselyTimerRunRepository.close`), así que una
corrida cerrada no se vuelve a cerrar ni recalcula su duración.

### El papel del heartbeat

El heartbeat **no cambia el estado**: escribe `timr_last_heartbeat` y nada
más. Su función es la de **señal de vida**:

- El frontend lo manda cada 60 s mientras la corrida está abierta
  (`apps/web/app/shared/composables/use-timer.ts:HEARTBEAT_MS = 60_000`).
- `GetCurrentTimer.execute` usa `timr_last_heartbeat` para decidir si la
  corrida quedó abandonada: si el último latido tiene más de 12 h, la
  cierra **en ese instante**, no en `start + 12 h`, "porque el tiempo que
  el usuario estuvo realmente con la pantalla abierta es el que se
  factura".
- Si la corrida nunca latió (el navegador se cerró nada más arrancar), el
  auto-cierre usa `start + 12 h` como `end`.
- El instante del latido lo decide **el servidor**: el contrato del
  heartbeat sólo lleva `timer_id`
  (`packages/contract/src/time/timer-contracts.ts:heartbeatTimerInputSchema`),
  de modo que un cliente no puede alargar su propia corrida ni falsear el
  abandono.

Nota: el [PRD-v2](../../PRD-v2.md) §8.4 describe el heartbeat "por
websocket cada 30 s"; el código manda el latido por oRPC (HTTP) cada 60 s
(`HEARTBEAT_MS = 60_000` en
`apps/web/app/shared/composables/use-timer.ts`). El código es la fuente de
verdad de lo que corre.

## La máquina del frontend (`timerMachine`)

La máquina XState del navegador (`apps/web/app/machine/timer.ts`) **no es
la fuente de verdad**: refleja el estado del timer para el navegador. El
`start` viene del servidor, así que el reloj local se recalcula desde él
("cerrar el browser no pierde tiempo", [PRD-v2](../../PRD-v2.md) §8.4).

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> running : START (server abrió la corrida)
    idle --> running : SYNC con corrida (guard hasRun)
    idle --> idle : SYNC sin corrida (clearRun)
    running --> running : START (reemplaza la corrida: el server cerró la anterior)
    running --> running : TICK (recalcula el transcurrido)
    running --> idle : STOPPED (clearRun)
    running --> running : SYNC con corrida (guard hasRun)
    running --> idle : SYNC sin corrida (clearRun)
```

| Desde | Hacia | Disparador | Guardia | Código |
|---|---|---|---|---|
| — | `idle` | El actor arranca | — | `apps/web/app/machine/timer.ts:timerMachine` (estado inicial) |
| `idle` | `running` | `START` con la corrida que devolvió el server | — | `timerMachine` → acción `setRun` |
| `idle` / `running` | `running` | `SYNC` con una corrida | `hasRun`: el evento trae `run !== null` | `timerMachine` → guard `hasRun`, acción `sync` |
| `idle` / `running` | `idle` | `SYNC` sin corrida | — | `timerMachine` → acción `clearRun` |
| `running` | `running` | `START` mientras ya corría | Sin transición de estado: la acción `setRun` **adopta** la corrida nueva | `timerMachine` (transición `START` del estado `running`) |
| `running` | `running` | `TICK` (cada 1 s) | — | `timerMachine` → acción `tick` |
| `running` | `idle` | `STOPPED` | — | `timerMachine` → acción `clearRun` |

La transición `START` dentro de `running` existe por un motivo concreto,
explicado en el propio archivo: el servidor **cierra la corrida anterior y
abre la nueva** (la regla "una sola corrida abierta"), así que la UI tiene
que adoptar la nueva. Sin esa transición el `START` se ignoraba y la barra
seguía mostrando la corrida ya cerrada, con el reloj corriendo y sin forma
de pararla.

## Hallazgos

1. **El auto-cierre de 12 h es perezoso: no hay ninguna tarea que lo
   ejecute.** `GetCurrentTimer.execute` cierra la corrida abandonada, pero
   sólo cuando alguien llama a `time.current`. En el API no hay ningún
   `setInterval` ni worker de timers (el único barrido periódico es el de
   la cola de emails, `apps/api/src/http/composition-root.ts:startEmailSweeper`).
   Una corrida abandonada queda con `timr_end IS NULL` en la base hasta que
   el usuario vuelve a abrir la pantalla o arranca otro timer.
   *Consecuencia:* el índice único `idx_timer_run_user_open` sigue
   aplicando mientras tanto, así que el usuario no puede dejar dos
   corridas abiertas, pero la corrida abandonada queda "contando" tiempo
   para quien la mire.
2. **`time.current` puede devolver una corrida ya cerrada.**
   `GetCurrentTimer.execute` auto-cierra la corrida abandonada y **devuelve
   la fila cerrada** (con `end` y `duration_seconds`), no `null`. El
   frontend trata cualquier respuesta no nula como "corriendo"
   (`apps/web/app/shared/composables/use-timer.ts:readServerState`): manda
   `SYNC` con esa corrida, la máquina cae en `running` y el reloj queda
   congelado en `duration_seconds` (`apps/web/app/domain/time/entities.ts:elapsedSeconds`
   devuelve la duración guardada cuando la corrida tiene `end`). La UI
   muestra un timer "corriendo" que en realidad está cerrado hasta el
   siguiente `sync`.
   *Open question (owner: frontend):* ¿`current` debería devolver `null`
   cuando la corrida quedó abandonada, o el frontend debería mirar
   `timer_end` para no adoptarla?
3. **El esquema permite más de una corrida abierta; la base es la que lo
   impide.** `timer_run` no tiene ninguna constraint que diga "una sola
   corrida abierta por usuario": la regla vive en el índice parcial único
   `idx_timer_run_user_open` (migración `009`). Antes de esa migración el
   índice era parcial pero **no único** y la regla no estaba garantizada
   (lo cuenta el encabezado de `009_timer_run_unique_open_index.ts`).
4. **`timr_deleted_at` existe y filtra, pero nadie lo escribe.** Todas las
   queries del repositorio filtran `timr_deleted_at IS NULL` y el índice
   parcial lo incluye en su `WHERE`, pero no hay ninguna ruta del código que
   lo escriba: el contrato no declara un `time.remove` y no hay caso de uso
   de borrado. La columna es, hoy, siempre `NULL`.
5. **La duración que se guarda tiene tope de 12 h, pero el elapsed en
   pantalla no.** `StopTimer.execute` y `StartTimer.execute` cierran con
   `end = min(now, start + MAX_TIMER_MS)`, así que la duración registrada
   nunca pasa de 12 h. El `elapsedSeconds` del frontend
   (`apps/web/app/domain/time/entities.ts`) no tiene tope: una corrida
   abierta 30 h muestra 30 h en la barra y, al pararse, se registra 12 h.
6. **Un `stop` y un `heartbeat` simultáneos pueden terminar en 500.**
   `KyselyTimerRunRepository.close` y `.heartbeat` filtran por
   `timr_end is null` y usan `executeTakeFirstOrThrow()`: si otra
   transacción cerró la corrida entre la lectura y la escritura, el
   `UPDATE` no devuelve filas y la excepción sube cruda al handler
   (`INTERNAL_SERVER_ERROR`, 500), porque no es un error de dominio
   reconocido por `apps/api/src/http/error-mapping.ts`. El caso de uso
   `HeartbeatTimer.execute` devuelve la corrida ya cerrada sin tocarla
   cuando la ve cerrada, pero la carrera entre la comprobación y el
   `UPDATE` sigue abierta.
7. **`origin` no distingue "reanudar" de "reiniciar".** En
   `apps/web/app/ui/views/time.vue`, tanto el botón "Reanudar"
   (`onResume`) como el de "Reiniciar" (`onRestart`) arrancan con
   `origin: "resumed"`; lo que los diferencia es qué campos copian de la
   corrida anterior (tarea, cliente, tipo y categoría), no el valor
   guardado. Tampoco existe ningún vínculo entre la corrida reanudada y la
   que continúa: `timer_run` no tiene columna ni FK que las relacione.
8. **Desde la barra, un timer nunca queda ligado a una tarea.** La barra
   ofrece un `datalist` con los títulos de las tareas del usuario
   (`apps/web/app/ui/molecules/timer-bar.vue`), pero al arrancar sólo emite
   el texto (`emit("start", trimmed)`) y `apps/web/app/ui/views/time.vue:onStart`
   llama a `start({ title })` sin `taskId`. El vínculo con la tarea sólo
   ocurre al reanudar o reiniciar una corrida del historial. La
   especificación de producto ([PRD-v2](../../PRD-v2.md) §8.4, punto 1) pide que
   seleccionar una tarea ligue el timer a ella.
   *Open question (owner: producto):* ¿el autocomplete de la barra debería
   ligar la tarea, o el vínculo por tarea es sólo al reanudar?
9. **La pantalla de `/time` no filtra los tipos por el módulo `time`.**
   `useTimeFilters` pide los tipos con `listTaskTypes()`
   (`apps/web/app/shared/composables/use-time-filters.ts`), que llama a
   `config.types.list` con `modules: []`, y en el API "modules vacío = sin
   filtro (mostrar todos)" (`apps/api/src/application/types/list-types.ts:ListTypes.execute`).
   El dropdown de tipos ofrece por tanto **todos** los tipos del usuario,
   incluidos los de tareas, aunque la migración
   `010b_type_modules_time.ts` ya define el módulo `time` para el timer.
10. **Si el navegador muere, la corrida queda abierta en el servidor hasta
    que alguien vuelve.** El heartbeat es lo único que avisa de que el
    timer sigue vivo, y deja de llegar cuando la pestaña muere: la fila
    queda con `timr_end IS NULL` y su último `timr_last_heartbeat` congelado.
    Mientras tanto, el tiempo sigue corriendo (el `start` es del servidor), y
    el auto-cierre de 12 h **no** se dispara solo: sólo ocurre en la
    siguiente llamada a `time.current` (ver el hallazgo 1). Cuando el
    usuario vuelve dentro de las 12 h, la corrida sigue abierta y el
    frontend recalcula el transcurrido desde el `start` del servidor, así
    que **el tiempo no se pierde**; cuando vuelve después de las 12 h, la
    corrida se auto-cierra **en su último latido**, que es el tiempo que el
    usuario estuvo realmente con la pantalla abierta
    (`GetCurrentTimer.execute`).
11. **El historial que se guarda en pantalla está truncado a 200 filas.**
    `useTimer` pide `listTimerRuns({ limit: 200 })` y de ahí salen las
    tarjetas de totales ("hoy", "esta semana", "la más larga"), que se
    calculan sobre esa lista recortada
    (`apps/web/app/shared/composables/use-timer.ts`). El contrato permite
    hasta 500 (`timer_limit`, `max(500)`), pero no hay paginación: un
    usuario con más de 200 corridas ve totales y un historial incompletos.

## Open questions

- `TBD (owner: backend)` — ¿debería existir una tarea periódica que
  cierre las corridas abandonadas, en lugar de depender de que el usuario
  llame a `time.current`?
- `TBD (owner: frontend)` — ¿cómo debe tratar el frontend un
  `time.current` que devuelve una corrida ya cerrada por auto-cierre?
- `TBD (owner: producto)` — ¿la barra del timer debe ligar la corrida a la
  tarea elegida, y el "reiniciar" debería distinguirse de "reanudar" en el
  `origin` guardado?
- `TBD (owner: producto)` — ¿el historial debería paginarse para no
  truncar a 200 filas?
