---
title: Tasks (kanban) — feature
owner: TBD
sources:
  - apps/web/app/ui/views/tasks.vue
  - apps/web/app/ui/organisms/kanban-board.vue
  - apps/web/app/ui/organisms/task-drawer.vue
  - apps/web/app/ui/molecules/task-card.vue
  - apps/web/app/shared/composables/use-tasks.ts
  - apps/web/app/shared/composables/use-route-search.ts
  - apps/web/app/domain/task/entities.ts
  - apps/web/app/infrastructure/task/orpc-task.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/tasks/tasks-routes.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/application/tasks/**
  - apps/api/src/infrastructure/kysely/task-repository.ts
  - apps/api/src/infrastructure/kysely/task-state-repository.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - packages/contract/src/task/contracts.ts
verified: 340e51f
status: current
---

# Tasks (kanban)

## Qué hace

El tablero de trabajo del usuario: una lista de tareas agrupadas en
**columnas** que el usuario mismo define (nombre, orden, color). Cada tarea
pertenece a una columna y dentro de la columna tiene un orden manual
(orden fraccional). La pantalla `/tasks` ofrece tres vistas del mismo
conjunto —kanban (por defecto), grilla y lista—, un buscador por título, un
filtro por vencimiento que vive en la URL y un drawer lateral para crear y
editar tareas.

Casos de uso, uno por línea:

- Ver el tablero del usuario y arrastrar una tarea de una columna a otra.
- Crear una tarea con título, descripción, cliente, tipo, categoría y
  vencimiento (el tipo es opcional).
- Editar o borrar una tarea desde el drawer.
- Configurar las columnas del tablero (nombre, posición, color) desde
  Config → Estados.

## Quién la usa

El usuario autenticado de la aplicación (un freelancer) en su navegador:
`apps/web/app/ui/views/tasks.vue` es la pantalla de la ruta `/tasks`
(`apps/web/app/router/routes.ts`). Toda la feature está detrás de la
sesión: los procedimientos oRPC resuelven el `userId` desde la cookie
(`apps/api/src/http/request-user.ts:requireUserId`).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    subgraph web["apps/web — Nuxt 4 (SPA)"]
        view["TasksView<br/>ui/views/tasks.vue"]
        board["KanbanBoard<br/>ui/organisms/kanban-board.vue"]
        drawer["TaskDrawer<br/>ui/organisms/task-drawer.vue"]
        card["TaskCard<br/>ui/molecules/task-card.vue"]
        comp["useTasks<br/>shared/composables/use-tasks.ts"]
        dom["entities.ts<br/>domain/task/entities.ts"]
        adapt["orpc-task.ts<br/>infrastructure/task/orpc-task.ts"]
    end
    subgraph api["apps/api — Nitro 3"]
        proc["createTaskProcedures<br/>http/tasks/tasks-routes.ts"]
        legacy["2 handlers legacy<br/>http/router.ts"]
        uc["Casos de uso<br/>application/tasks/*"]
        repo["KyselyTaskRepository<br/>KyselyTaskStateRepository"]
    end
    db[("PostgreSQL 17<br/>task, task_state")]
    contract["@crm/contract<br/>task/contracts.ts"]

    view --> board
    view --> drawer
    view --> comp
    board --> card
    comp --> adapt
    adapt -->|"RPCLink: /rpc/tasks/*"| proc
    adapt -->|"fetch crudo: /rpc/tasks/categories-by-type"| legacy
    proc --> uc
    legacy --> uc
    uc --> repo
    repo --> db
    contract -.->|"zod: entrada y salida"| proc
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `TasksView` | Pantalla de `/tasks`: vistas kanban/grilla/lista, buscador, filtro de vencimiento (en la URL), y puente con el drawer y el tablero | `apps/web/app/ui/views/tasks.vue` |
| `KanbanBoard` | Vista controlada del tablero: una columna por estado, drag & drop (`vue-draggable-plus` vía `apps/web/app/shared/vendor/dnd/DragList.vue`); emite `move` con la intención semántica, no con el estado final | `apps/web/app/ui/organisms/kanban-board.vue` |
| `TaskCard` | Tarjeta del tablero: título, cliente, chip de categoría y vencimiento | `apps/web/app/ui/molecules/task-card.vue` |
| `TaskDrawer` | Drawer de alta/edición: título, descripción (rich text), cliente, tipo, cascada de categoría, vencimiento. No edita la columna (ver el comentario de I-05 en el archivo) | `apps/web/app/ui/organisms/task-drawer.vue` |
| `useTasks` | Estado de la pantalla: carga tablero + lookups, y el **move optimista** (rebuild local + rollback con snapshot) | `apps/web/app/shared/composables/use-tasks.ts` |
| `entities.ts` (dominio web) | Modelo de lectura en camelCase y funciones puras: `tasksByColumn`, `filterTasks`, `dueBucket`, `moveNeighbors`, `sortColumns` | `apps/web/app/domain/task/entities.ts` |
| `orpc-task.ts` (adaptador web) | Único lugar que habla con la API sobre tareas: traduce snake_case ↔ camelCase | `apps/web/app/infrastructure/task/orpc-task.ts` |
| `callTasks` / `callCategoriesByType` | Puerta al cliente oRPC y al `fetch` crudo del endpoint legacy | `apps/web/app/shared/vendor/orpc/client.ts` |
| `createTaskProcedures` | Procedimientos oRPC del contexto `tasks`: `list`, `get`, `create`, `update`, `move`, `remove`, `states.*`, `clients.search`; mapea dominio → wire | `apps/api/src/http/tasks/tasks-routes.ts` |
| Handlers legacy | `tasks/types-for-form` y `tasks/categories-by-type`: wire JSON plano y entrada por query string, servidos a mano por el router | `apps/api/src/http/router.ts`, `apps/api/src/http/tasks/tasks-routes.ts` |
| Casos de uso | `CreateTask`, `UpdateTask`, `MoveTask`, `DeleteTask`, `GetTask`, `ListTasks`, `CreateTaskState`, `UpdateTaskState`, `DeleteTaskState`, `ReorderTaskStates`, `ListTaskStates`, `ListTypesForForm`, `ListCategoriesByType`, `ListClientsForSelector` | `apps/api/src/application/tasks/` |
| Repositorios kysely | `KyselyTaskRepository` y `KyselyTaskStateRepository`: las queries sobre `task` y `task_state` (orden por `task_kanban_order`, soft delete) | `apps/api/src/infrastructure/kysely/task-repository.ts`, `apps/api/src/infrastructure/kysely/task-state-repository.ts` |
| Contrato | Schemas zod de entrada y salida del contexto `tasks` y mapa de errores declarados | `packages/contract/src/task/contracts.ts` |

## Dependencias

**Usa** (otras features de las que depende):

- **Config** — los tipos (`types.type_modules` incluye `tasks`) y las
  categorías (`categories.cate_type_id`) que clasifican una tarea; el
  frontend los pide por el contexto `config`
  (`apps/web/app/infrastructure/task/orpc-task.ts:listTaskTypes`,
  `listAllCategories`). Los tipos son **opcionales**: una tarea puede
  existir sin tipo (`apps/api/src/application/tasks/create-task.ts:CreateTask.execute`).
- **Clients** — el cliente es opcional y se elige en el drawer
  (`apps/web/app/infrastructure/client/orpc-client.ts:listClients`).
- **Time (timer)** — una corrida del timer puede apuntar a una tarea
  (`timer_run.timr_task_id`, `apps/api/src/infrastructure/kysely/database.ts:TimerRunTable`).
  La columna **no tiene FK** a `task` (`migrations/008_timer_runs.ts`).
- **Projects** — hoy la dependencia es **solo de plan**: la tabla `project`
  existe (`migrations/011_projects.ts`) pero `task` no tiene columna de
  proyecto ni de identificador; el vínculo llega con la migración
  `012_task_linear_fields`, que sigue pendiente (ver [data](data.md) y
  [states](states.md)).

**Usada por**:

- **Dashboard** — resume las tareas del usuario (conteos por columna, tareas
  recientes y total) y carga sus columnas
  (`apps/web/app/shared/composables/use-dashboard.ts`, que consume
  `apps/web/app/infrastructure/tasks/orpc-tasks.ts`).
- **Config** — la pantalla de Config → Estados administra las columnas; las
  procedures viven en el contexto `tasks` (`tasks.states.*`) aunque la UI
  esté en la feature de config (`apps/web/app/ui/organisms/config-drawers/config-state-drawer.vue`).

## Ver también

- [Datos](data.md) — modelo de datos y diccionario.
- [Estados](states.md) — el "estado" es una fila de `task_state`; transiciones y hallazgos.
- [Flujos](flows.md) — crear, mover y los dos endpoints legacy.
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) ·
  [Autenticación](../../security/auth.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Projects](../projects/README.md) (el vínculo con proyectos está pendiente) ·
  [Contrato del wire](../../PRD-v5.md) (§12.1 y §12.2).
