---
title: Tasks (kanban) — flujos
owner: TBD
sources:
  - apps/web/app/ui/views/tasks.vue
  - apps/web/app/ui/organisms/kanban-board.vue
  - apps/web/app/ui/organisms/task-drawer.vue
  - apps/web/app/shared/composables/use-tasks.ts
  - apps/web/app/domain/task/entities.ts
  - apps/web/app/infrastructure/task/orpc-task.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/tasks/tasks-routes.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/tasks/create-task.ts
  - apps/api/src/application/tasks/move-task.ts
  - apps/api/src/application/tasks/move-task.helpers.ts
  - apps/api/src/application/tasks/errors.ts
  - apps/api/src/application/tasks/list-types-for-form.ts
  - apps/api/src/application/tasks/list-categories-by-type.ts
  - apps/api/src/infrastructure/kysely/task-repository.ts
  - apps/api/src/infrastructure/kysely/type-lookup-repository.ts
  - apps/api/src/infrastructure/kysely/category-lookup-repository.ts
  - packages/contract/src/task/contracts.ts
verified: 340e51f
status: current
---

# Flujos

## Crear una tarea

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as TaskDrawer
    participant V as TasksView
    participant C as useTasks
    participant A as orpc-task.ts
    participant R as oRPC tasks.create
    participant UC as CreateTask
    participant DB as PostgreSQL

    U->>D: "Nueva tarea" (o el "+" de una columna)
    D->>V: emit submit {title, description, typeId, categoryId, clientId, dueDate}
    V->>C: add(...) (stateId: la columna del "+" o la primera)
    C->>C: stateId = input.stateId ?? columns[0].id
    C->>A: createTask(input)
    A->>R: POST /rpc/tasks/create {json: {...}}
    R->>R: requireUserId(context) — la sesión resuelve el userId
    R->>UC: execute({userId, title, typeId, categoryId, clientId, stateId, dueDate})
    UC->>DB: taskStateRepository.findById(stateId)
    alt el estado no existe o es de otro usuario
        DB-->>UC: undefined
        UC-->>R: TaskStateNotFound
        R-->>A: 404 {code: "TASK_STATE_NOT_FOUND"}
    else estado válido
        DB-->>UC: TaskStateRow
        UC->>DB: taskRepository.listByColumn(userId, stateId)
        DB-->>UC: TaskRow[] ordenados por task_kanban_order
        UC->>UC: order = max(order) + 1024 (o 1024 si la columna está vacía)
        UC->>DB: INSERT task (task_type_id NULL si no hay tipo; task_cate_id NULL si no hay tipo)
        UC-->>R: TaskRow
        R-->>A: 200 TaskWire (snake_case)
        A-->>C: Task (camelCase)
        C->>C: tasks.value = [...tasks, created]
        C-->>V: Task
        V->>D: close (la URL pierde drawer/edit)
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión válida | `requireUserId` (`apps/api/src/http/request-user.ts`) | 401 `UNAUTHORIZED` | El error sube por `add` y el drawer muestra `config.drawer.saveError` (`apps/web/app/ui/views/tasks.vue:submitTask`) |
| Falta `task_tast_id` | `tasks-routes.ts:create` (chequeo previo a la base) | 400 `INVALID_INPUT` | Igual que arriba |
| Título vacío o de más de 200 caracteres; descripción de más de 50 000; id que no es UUID | Contrato (`taskTitleSchema`, `taskDescriptionSchema`, `uuidSchema`) | 400 (validación del contrato) | Idem |
| La columna no existe o es de otro usuario | `CreateTask.execute` | 404 `TASK_STATE_NOT_FOUND` | Idem |
| Sin columnas configuradas | `useTasks.add` (antes de llamar a la API) | excepción local `"no hay columnas: la tarea no puede crearse"` | El drawer muestra el error de guardado |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` (el detalle no se filtra) | Idem |

No hay reintentos ni clave de idempotencia: cada "Guardar" es un `POST` y el
frontend no reintenta.

## Mover una tarea de columna

El movimiento es **optimista en el frontend**: el tablero se reconstruye
localmente antes de que la API responda, y se revierte al snapshot previo
si la llamada falla.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant B as KanbanBoard
    participant V as TasksView
    participant C as useTasks
    participant A as orpc-task.ts
    participant R as oRPC tasks.move
    participant UC as MoveTask
    participant DB as PostgreSQL

    U->>B: arrastra la tarjeta a otra columna
    B->>B: onEnd: lee data-task-id del DOM y el data-state-id del destino
    B->>V: emit move {id, targetStateId, index, columnTasks}
    V->>C: move(payload)
    C->>C: snapshot = tasks.value
    C->>C: order optimista = (prev + next) / 2 y rebuild de la columna
    C->>A: moveTask({id, targetStateId, ...vecinos})
    A->>R: POST /rpc/tasks/move {json: {task_id, target_state_id, prev_task_id?, next_task_id?}}
    R->>R: requireUserId(context)
    R->>UC: execute({userId, taskId, targetStateId, prevTaskId, nextTaskId})
    UC->>DB: BEGIN (transactionManager.run)
    UC->>DB: taskRepository.findById(taskId)
    alt la tarea no existe o no es del usuario
        UC-->>R: TaskNotFound
        UC->>DB: ROLLBACK
        R-->>A: 404 {code: "TASK_NOT_FOUND"}
        A-->>C: excepción
        C->>C: tasks.value = snapshot (se revierte el tablero)
        C-->>V: excepción
        V->>V: el error se traga (sin toast)
    else los vecinos no están en la columna destino
        UC-->>R: InvalidKanbanOrder
        UC->>DB: ROLLBACK
        R-->>A: 409 {code: "INVALID_KANBAN_ORDER"}
        A-->>C: excepción → se revierte el tablero
    else ok
        UC->>DB: listByColumn(userId, targetStateId)
        UC->>UC: calcula el orden (midpoint / prepend / append)
        UC->>DB: UPDATE task SET task_tast_id = targetStateId
        UC->>DB: persistOrders([{id, order}])
        opt el hueco está agotado (gap menor que 1e-6)
            UC->>DB: rebalanceColumn(las otras tareas de la columna)
        end
        UC->>DB: COMMIT
        UC-->>R: void
        R-->>A: 200 {ok: true}
        A-->>C: Task (el cliente la tipa como TaskWire)
        C->>C: reemplaza la tarea por la devuelta
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión | `requireUserId` | 401 `UNAUTHORIZED` | El tablero se revierte (snapshot) y el error no se muestra como toast: `tasks.vue:onMove` lo captura y lo descarta (PRD-v4 §11.5: error inline, no bloqueante) |
| La tarea no existe o no es del usuario | `MoveTask.execute` | 404 `TASK_NOT_FOUND` | Ídem |
| Los vecinos no están en la columna destino | `MoveTask.execute` | 409 `INVALID_KANBAN_ORDER` | Ídem |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` | Ídem; el rollback de la transacción deja el tablero intacto |

Observaciones:

- **El reordenamiento dentro de la columna es el mismo endpoint**: `move`
  con `prev_task_id` / `next_task_id` opcionales. Sin vecinos, el servidor
  hace append al final de la columna destino
  (`apps/api/src/application/tasks/move-task.helpers.ts:appendOrder`).
- **El frontend reordena antes de que el servidor responda** y el error sólo
  se ve en la próxima carga (`useTasks.load` deja el error en
  `tasks.loadError`).
- **La respuesta del move no contiene la tarea.** El contrato declara
  `{ok: true}` (`moveTaskOutputSchema`) y la route devuelve `{ok: true}`,
  pero el cliente web declara la salida del move como `TaskWire`
  (`apps/web/app/shared/vendor/orpc/client.ts:TaskProcedureMap`). En
  ejecución, `useTasks.move` recibe `{ok: true}`, `updated.id` es
  `undefined` y el `map` no reemplaza ninguna tarea: el tablero conserva el
  orden optimista local hasta la próxima carga. *Open question (owner:
  frontend):* ¿el cliente debe tipar `{ok: true}` y recargar, o el
  contrato debe devolver la tarea movida?
- No hay reintentos: un fallo de red deja el tablero en el estado previo al
  arrastre.

## Los dos endpoints legacy (fuera de oRPC)

`tasks/types-for-form` y `tasks/categories-by-type` no son procedures
oRPC: devuelven un **array JSON plano** (no el envelope `{json: ...}`) y
leen la entrada del **query string**. Por eso el router los sirve a mano
(`apps/api/src/http/router.ts`) y el frontend los consume con un `fetch`
crudo (`apps/web/app/shared/vendor/orpc/client.ts:callCategoriesByType`).
Aceptan kebab-case y camelCase en la ruta
(`/rpc/tasks/types-for-form` y `/rpc/tasks/typesForForm`).

### `tasks/categories-by-type` (el que usa el drawer)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as TaskDrawer
    participant A as orpc-task.ts
    participant RT as router.ts
    participant H as handler legacy
    participant UC as ListCategoriesByType
    participant DB as PostgreSQL

    U->>D: elige un tipo
    D->>A: listCategoriesForType(typeId)
    A->>RT: POST /rpc/tasks/categories-by-type?type_id=... (body {})
    RT->>RT: rpcServer.handle(...) no matchea → sigue por el camino legacy
    RT->>RT: resolveUserIdFromSession (cookie crm_session → GetSession)
    alt sin sesión válida
        RT-->>A: 401 {defined: true, code: "UNAUTHORIZED", message: "Authentication required"}
    else con sesión
        RT->>RT: withRequestHeader(event, "x-user-id", userId)
        RT->>H: handler H3Event
        H->>H: readUserId(event) + getQuery(event)
        H->>H: listCategoriesByTypeInputSchema.parse(query)
        alt type_id no es un UUID
            H-->>RT: ZodError
            RT-->>A: 500 {code: "INTERNAL_SERVER_ERROR"} (el ZodError no tiene code)
        else ok
            H->>UC: execute({userId, typeId})
            UC->>DB: categories WHERE cate_user_id = userId AND cate_type_id = typeId AND cate_deleted_at IS NULL
            DB-->>UC: CategoryRow[]
            UC-->>H: CategoryRow[]
            H-->>RT: CategoryForForm[] (array plano)
            RT-->>A: 200 [ {cate_id, cate_name, cate_type_id}, ... ]
            A-->>D: CategoryOption[]
        end
    end
```

### `tasks/types-for-form`

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente HTTP
    participant RT as router.ts
    participant H as handler legacy
    participant UC as ListTypesForForm
    participant DB as PostgreSQL

    C->>RT: POST /rpc/tasks/types-for-form?clie_id=... (body {})
    RT->>RT: ¿hay cookie de sesión?
    alt sin sesión
        RT-->>C: 401 {code: "UNAUTHORIZED"}
    else con sesión
        RT->>H: handler H3Event con el header x-user-id inyectado
        H->>H: listTypesForFormInputSchema.parse(query)
        H->>UC: execute({userId, clieId})
        UC->>DB: type_categories_client WHERE tccl_user_id = userId AND tccl_deleted_at IS NULL
        alt sin clie_id
            UC->>DB: ... AND tccl_clie_id IS NULL (filas globales)
        else con clie_id
            UC->>DB: ... AND tccl_clie_id = clieId
        end
        DB-->>UC: TypeCategoriesClientRow[]
        UC-->>H: filas
        H-->>RT: TypeForForm[] — type_name cae al type_id y type_modules a []
        RT-->>C: 200 [ {type_id, type_name, type_modules}, ... ]
    end
```

Caminos de falla de los dos endpoints:

| Falla | Dónde | Respuesta | Notas |
|---|---|---|---|
| Sin cookie de sesión (o sesión inválida) | `router.ts:resolveUserIdFromSession` | 401 `{defined: true, code: "UNAUTHORIZED", message: "Authentication required"}` | Es el fix del hole que permitía a un caller sin cookie leer datos de otro usuario (`apps/api/src/http/tasks/tasks-routes.integration.test.ts`, caso "los endpoints legacy sin sesión responden 401") |
| `type_id` / `clie_id` que no es UUID | `listCategoriesByTypeInputSchema.parse` / `listTypesForFormInputSchema.parse` | **500 `INTERNAL_SERVER_ERROR`** | El `ZodError` de zod 4 no tiene propiedad `code`, así que no entra en la allow-list de `mapDomainErrorToStatus` y se responde como error genérico. El comentario de `runOrMapError` menciona un 400 de validación que el código no produce |
| Ruta desconocida | `router.ts` | 404 en texto plano (`"Not Found"`) | No es un envelope oRPC |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` (sin filtrar el detalle) | — |

Notas de uso:

- El frontend **ya no usa `types-for-form`**: el drawer pide los tipos al
  contexto `config` (`apps/web/app/infrastructure/task/orpc-task.ts:listTaskTypes`),
  porque el wire de `types-for-form` es lossy — devuelve el id del tipo
  como nombre (`asTypeForForm` en `tasks-routes.ts`).
- `categories-by-type` **sí** se usa: es la cascada de categorías del drawer
  (`task-drawer.vue` → `listCategoriesForType`). Su respuesta no trae
  `cate_color`, así que el chip de categoría del drawer no puede usar el
  color del dato (la lista global de categorías sí lo trae).
- Ninguno de los dos reintenta ni cachea.

## Ver también

- [README](README.md) · [Datos](data.md) · [Estados](states.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Autenticación](../../security/auth.md).
