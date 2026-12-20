---
title: Tasks (kanban) — estados
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/infrastructure/kysely/migrations/010_profile_due_date_and_data_colors.ts
  - apps/api/src/application/tasks/move-task.ts
  - apps/api/src/application/tasks/move-task.helpers.ts
  - apps/api/src/application/tasks/create-task.ts
  - apps/api/src/application/tasks/update-task.ts
  - apps/api/src/application/tasks/delete-task.ts
  - apps/api/src/application/tasks/create-task-state.ts
  - apps/api/src/application/tasks/update-task-state.ts
  - apps/api/src/application/tasks/delete-task-state.ts
  - apps/api/src/application/tasks/reorder-task-states.ts
  - apps/api/src/application/tasks/errors.ts
  - apps/api/src/infrastructure/kysely/task-repository.ts
  - apps/api/src/infrastructure/kysely/task-state-repository.ts
  - apps/web/app/domain/task/entities.ts
  - packages/contract/src/task/contracts.ts
verified: 340e51f
status: current
---

# Estados

## El "estado" de una tarea no es una columna: es una fila de `task_state`

La tabla `task` **no tiene ninguna columna de estado**. Lo que el tablero
muestra como columna es la fila de `task_state` a la que apunta
`task.task_tast_id` (FK `NOT NULL` a `task_state(tast_id)`, creada en
`apps/api/src/infrastructure/kysely/migrations/002_tasks.ts`).

Evidencia leída:

- `apps/api/src/infrastructure/kysely/database.ts:TaskTable` — los campos de
  `task` son `task_id`, `task_user_id`, `task_title`, `task_description`,
  `task_clie_id`, `task_type_id`, `task_cate_id`, `task_tast_id`,
  `task_kanban_order`, `task_due_date`, `task_created_at`,
  `task_updated_at`, `task_deleted_at`. Ninguno es un estado.
- `apps/api/src/infrastructure/kysely/database.ts:TaskStateTable` — las
  columnas de la columna del tablero son `tast_id`, `tast_user_id`,
  `tast_name`, `tast_order`, `tast_color`, `tast_created_at`,
  `tast_deleted_at`.
- `packages/contract/src/task/contracts.ts:taskStateSchema` — el wire de la
  columna sólo lleva `tast_id`, `tast_name`, `tast_order`, `tast_color`.

Consecuencia: **el conjunto de estados es dato del usuario**, no un enum
del sistema. Por eso el diagrama de estados de una tarea no puede mostrar
estados fijos; lo que se puede dibujar (y lo que se dibuja abajo) es el
ciclo de vida de la **fila**: la columna (`task_state`) y la tarea (`task`).

## La columna del tablero (`task_state`)

```mermaid
stateDiagram-v2
    [*] --> Activa : create (CreateTaskState.execute)
    Activa --> Activa : update nombre/color (UpdateTaskState.execute)
    Activa --> Activa : reorder (ReorderTaskStates.execute)
    Activa --> Eliminada : soft delete (DeleteTaskState.execute)
    Eliminada --> [*]
```

| Desde | Hacia | Disparador | Guardia | Código |
|---|---|---|---|---|
| — | Activa | `tasks.states.create` | La columna se crea al final del tablero: `order = max(order) + 1` | `apps/api/src/application/tasks/create-task-state.ts:CreateTaskState.execute` |
| Activa | Activa | `tasks.states.update` | La columna debe pertenecer al usuario | `apps/api/src/application/tasks/update-task-state.ts:UpdateTaskState.execute` |
| Activa | Activa | `tasks.states.reorder` | El conjunto de ids debe cubrir **exactamente** todas las columnas activas del usuario (reorden parcial → `Unauthorized`) | `apps/api/src/application/tasks/reorder-task-states.ts:ReorderTaskStates.execute` |
| Activa | Eliminada | `tasks.states.remove` | La columna debe pertenecer al usuario | `apps/api/src/application/tasks/delete-task-state.ts:DeleteTaskState.execute` |
| Eliminada | (ninguna) | — | No hay código que la reviva | — |

Detalles que importan:

- El reordenamiento es **transaccional y en dos pasadas**
  (`ReorderTaskStates.execute`): primero escribe órdenes negativos
  (`-1000 - i`) y después los órdenes finales, para no chocar con la
  constraint `UNIQUE (tast_user_id, tast_order)` de `001_initial.ts` durante
  el intercambio.
- `Eliminado` es terminal: no hay `restore` en el código.

## La tarea (`task`)

```mermaid
stateDiagram-v2
    [*] --> EnUnaColumna : create (CreateTask.execute)
    EnUnaColumna --> EnUnaColumna : move a otra columna (MoveTask.execute)
    EnUnaColumna --> EnUnaColumna : update de campos (UpdateTask.execute)
    EnUnaColumna --> Eliminada : soft delete (DeleteTask.execute)
    Eliminada --> [*]
```

`EnUnaColumna` no es un estado del sistema: es el valor de
`task.task_tast_id`. El diagrama muestra el ciclo de vida de la fila
(viva / borrada) y la transición que cambia su columna.

| Desde | Hacia | Disparador | Guardia | Código |
|---|---|---|---|---|
| — | Columna X | `tasks.create` | `task_tast_id` es obligatorio (la route responde `INVALID_INPUT` si falta); el estado debe existir **y ser del usuario** (`TaskStateNotFound`); el tipo es opcional y, sin tipo, la categoría se descarta | `apps/api/src/application/tasks/create-task.ts:CreateTask.execute` |
| Columna A | Columna B | `tasks.move` | La tarea debe existir y ser del usuario (`TaskNotFound`); los vecinos, si vienen, deben estar en la columna destino (`InvalidKanbanOrder`) | `apps/api/src/application/tasks/move-task.ts:MoveTask.execute` |
| Columna A | Columna A | `tasks.update` | La tarea debe existir y ser del usuario; quitar el tipo limpia también la categoría | `apps/api/src/application/tasks/update-task.ts:UpdateTask.execute` |
| (cualquiera) | — | `tasks.remove` | La tarea debe existir y ser del usuario | `apps/api/src/application/tasks/delete-task.ts:DeleteTask.execute` |

### El movimiento entre columnas y el orden dentro de la columna

`MoveTask.execute` decide la posición en tres pasos
(`apps/api/src/application/tasks/move-task.helpers.ts`):

| Entrada (`prev_task_id` / `next_task_id`) | Orden calculado | Helper |
|---|---|---|
| Los dos | Punto medio `(prev + next) / 2` | `computeInsertOrder` |
| Sólo `next_task_id` | `min(order) / 2` (al principio de la columna) | `prependOrder` |
| Sólo `prev_task_id` o ninguno | `max(order) + 1024` (al final de la columna) | `appendOrder` |

El hueco se agota cuando la diferencia entre dos órdenes consecutivos baja de
`KANBAN_GAP_REBALANCE_THRESHOLD = 1e-6` (`shouldRebalance`): entonces el
caso de uso reescribe los órdenes de **las demás** tareas de la columna a
múltiplos de `KANBAN_DEFAULT_STEP = 1024` (`rebalanceColumn`), conservando
el orden relativo. Todo el movimiento (mover + persistir órdenes +
rebalancear) corre dentro de una única transacción
(`transactionManager.run`).

> Nota: el comentario de cabecera de `MoveTask.execute` dice que sin
> vecinos se responde `InvalidKanbanOrder`; el cuerpo real **no** hace eso:
> sin vecinos hace append al final de la columna. El comentario quedó viejo.

### El reordenamiento de las columnas

`ReorderTaskStates.execute` es el único camino seguro para cambiar el orden
de las columnas: exige el conjunto completo, valida que todos los ids
pertenezcan al usuario y escribe en dos pasadas dentro de una transacción.
La UI que lo dispara está en Config → Estados
(`apps/web/app/infrastructure/config/orpc-config.ts:reorderTaskStates`).

## Hallazgos

1. **Las categorías de estado de `D-v5-7` no están implementadas.**
   `docs/PRD-v5.md` (tabla de decisiones, `D-v5-7`) pide que cada estado
   configurable pertenezca a una de `backlog`, `unstarted`, `started`,
   `completed`, `canceled`, para que los reportes usen la categoría y no el
   nombre. En el esquema leído **no existe**: `task_state` sólo tiene
   `tast_name`, `tast_order` y `tast_color`
   (`database.ts:TaskStateTable`, `migrations/001_initial.ts:127-136` y
   `migrations/010_profile_due_date_and_data_colors.ts`), y el contrato
   tampoco declara una categoría (`taskStateSchema`). La migración que lo
   implementaría es `012_task_linear_fields`
   (`tast_category TEXT CHECK IN (backlog, unstarted, started, completed, canceled)`),
   que sigue pendiente según la nota de estado de `docs/PRD-v5.md` §12.2.
   *Open question (owner: producto):* ¿cuándo entra la migración 012 y qué
   pasa con los estados ya configurados por los usuarios (sus categorías
   habría que derivarlas del nombre)?
2. **Ninguna transición entre columnas está restringida.**
   `MoveTask.execute` no valida que `target_state_id` pertenezca al usuario:
   no consulta `taskStateRepository` y el `UPDATE` de
   `KyselyTaskRepository.moveTask` sólo exige que el id exista (la FK).
   Consecuencia: una tarea puede quedar apuntando a una columna de otro
   usuario. *Open question (owner: backend):* ¿se agrega la validación de
   pertenencia del `target_state_id`?
3. **`InvalidStateTransition` existe pero nadie la lanza.**
   `apps/api/src/application/tasks/errors.ts:InvalidStateTransition`
   (code `INVALID_STATE_TRANSITION`, 409 en el mapa de errores) sólo aparece
   en sus propios tests y en `error-mapping.test.ts`: no hay ninguna
   transición evaluada ni bloqueada en el código.
4. **Borrar una columna deja tareas huérfanas.**
   `DeleteTaskState.execute` marca `tast_deleted_at` y no reubica ni borra
   las tareas que la referencian. En el frontend esas tareas se agrupan bajo
   la clave `null` de `tasksByColumn`
   (`apps/web/app/domain/task/entities.ts:tasksByColumn`) y no se muestran en
   ninguna columna: quedan invisibles en el tablero.
5. **`task_updated_at` nunca cambia.** `KyselyTaskRepository.update` escribe
   sólo los campos del patch; `task_updated_at` conserva el valor del
   `INSERT`. El wire lo expone como `task_updated_at`, así que el frontend
   ve siempre la fecha de alta.
6. **Actualizar `tast_order` por `tasks.states.update` puede chocar con la
   constraint.** El camino previsto para cambiar el orden es
   `tasks.states.reorder` (dos pasadas); un `update` con `tast_order`
   nuevo puede violar `UNIQUE (tast_user_id, tast_order)` y terminar en un
   error crudo del driver → 500 (`INTERNAL_SERVER_ERROR`), porque el código
   de esa constraint no está en la allow-list de `error-mapping.ts`.
7. **`TASK_TITLE_MAX` y `TASK_DESCRIPTION_MAX`**
   (`apps/api/src/application/tasks/constants.ts`) duplican los límites que
   ya imponen los schemas zod del contrato (`taskTitleSchema`,
   `taskDescriptionSchema`) y no los usa ningún caso de uso.

## Open questions

- `TBD (owner: producto)` — ¿se implementa la categoría de estado
  (`D-v5-7`) y con qué migración?
- `TBD (owner: backend)` — ¿qué debe pasar con las tareas de una columna
  borrada: se migran a otra columna, se ocultan o se borran?
- `TBD (owner: backend)` — ¿la tarea debe llevar identificador propio
  (`<PROJECT_KEY>-<n>`, `D-v5-6`) y columna de proyecto? Hoy no tiene
  ninguna de las dos.
