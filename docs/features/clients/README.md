---
title: Clients — feature
owner: TBD
sources:
  - apps/web/app/ui/views/clients.vue
  - apps/web/app/ui/organisms/client-drawer.vue
  - apps/web/app/ui/molecules/client-card.vue
  - apps/web/app/shared/composables/use-clients.ts
  - apps/web/app/shared/composables/use-route-search.ts
  - apps/web/app/router/routes.ts
  - apps/web/app/router/search-schemas.ts
  - apps/web/app/domain/client/entities.ts
  - apps/web/app/infrastructure/client/orpc-client.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/clients/clients-routes.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/clients/**
  - apps/api/src/domain/ports/client-repository.ts
  - apps/api/src/domain/ports/client-lookup-repository.ts
  - apps/api/src/infrastructure/kysely/client-repository.ts
  - apps/api/src/infrastructure/kysely/client-lookup-repository.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - packages/contract/src/client/contracts.ts
verified: 340e51f
status: current
---

# Clients

## Qué hace

El padrón de **clientes** del usuario: las personas o empresas con las que
trabaja. Cada cliente tiene nombre (obligatorio), email y teléfono
(opcionales). La pantalla `/clients` los muestra en una grilla (o en lista,
según el modo de la vista base), con un buscador, y permite dar de alta,
editar y borrar.

Casos de uso, uno por línea:

- Ver el padrón de clientes del usuario y filtrarlo por nombre, email o
  teléfono.
- Crear un cliente con nombre, email y teléfono.
- Editar los datos de un cliente (los campos vacíos se guardan como `null`).
- Borrar un cliente: la UI pide una confirmación explícita y **lista las
  dependencias** (las tareas que lo tienen asignado) antes de hacerlo.

No hay **estados** de cliente: la tabla `client` no tiene columna de estado,
solo `clie_deleted_at` (soft delete). Por eso esta feature **no tiene
documento `states.md`**; el detalle está en [data](data.md).

## Quién la usa

El usuario autenticado de la aplicación (un freelancer) en su navegador:
`apps/web/app/ui/views/clients.vue` es la pantalla de la ruta `/clients`
(`apps/web/app/router/routes.ts:68`). Toda la feature está detrás de la
sesión: las procedures oRPC resuelven el `userId` desde la cookie
(`apps/api/src/http/request-user.ts:requireUserId`), y el repositorio
filtra siempre por `clie_user_id` (aislamiento multi-tenant).

El estado de la pantalla vive en la URL (`useRouteSearch("clients")`):
`drawer=new` abre el alta, `edit=<id>` la edición y `delete=1` el drawer
directamente en la confirmación de borrado
(`apps/web/app/router/search-schemas.ts:clientsSearchSchema`).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    subgraph web["apps/web — Nuxt 4 (SPA)"]
        view["ClientsView<br/>ui/views/clients.vue"]
        drawer["ClientDrawer<br/>ui/organisms/client-drawer.vue"]
        card["ClientCard<br/>ui/molecules/client-card.vue"]
        comp["useClients<br/>shared/composables/use-clients.ts"]
        dom["entities.ts<br/>domain/client/entities.ts"]
        adapt["orpc-client.ts<br/>infrastructure/client/orpc-client.ts"]
        orpcc["callClients<br/>shared/vendor/orpc/client.ts"]
    end
    subgraph api["apps/api — Nitro 3"]
        proc["createClientProcedures<br/>http/clients/clients-routes.ts"]
        uc["Casos de uso<br/>application/clients/*"]
        repo["KyselyClientRepository<br/>KyselyClientLookupRepository"]
    end
    db[("PostgreSQL 17<br/>client, type_categories_client")]
    contract["@crm/contract<br/>client/contracts.ts"]

    view --> drawer
    view --> card
    view --> comp
    comp --> dom
    comp --> adapt
    adapt --> orpcc
    orpcc -->|"RPCLink: /rpc/clients/*"| proc
    proc --> uc
    uc --> repo
    repo --> db
    contract -.->|"zod: entrada y salida"| proc
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `ClientsView` | Pantalla de `/clients`: cabecera con el contador, botón "Nuevo", buscador, grilla/lista y estado vacío; y el puente con el drawer (los parámetros de la URL deciden qué se abre) | `apps/web/app/ui/views/clients.vue` |
| `ClientDrawer` | Drawer de alta/edición: nombre, email y teléfono; y la **confirmación de borrado**, que muestra las dependencias cargadas antes de habilitar el botón de confirmar | `apps/web/app/ui/organisms/client-drawer.vue` |
| `ClientCard` | Tarjeta de la grilla: avatar de iniciales, nombre, teléfono, email y los botones de editar y borrar | `apps/web/app/ui/molecules/client-card.vue` |
| `useClients` | Estado de la pantalla: carga la lista, la filtra en local, y agrega/edita/borra en el array local | `apps/web/app/shared/composables/use-clients.ts` |
| `entities.ts` (dominio web) | Modelo de lectura en camelCase y funciones puras: `Client`, `clientInitials`, `filterClients`, `ClientDependencies` | `apps/web/app/domain/client/entities.ts` |
| `orpc-client.ts` (adaptador web) | Único lugar que habla con la API sobre clientes: traduce snake_case ↔ camelCase | `apps/web/app/infrastructure/client/orpc-client.ts` |
| `callClients` | Puerta al cliente oRPC del namespace `clients` | `apps/web/app/shared/vendor/orpc/client.ts:808` |
| `createClientProcedures` | Procedures oRPC del contexto `clients`: `list`, `get`, `create`, `update`, `remove`, `dependencies`; mapea la fila de dominio al wire | `apps/api/src/http/clients/clients-routes.ts` |
| Casos de uso | `ListClients`, `GetClient`, `CreateClient`, `UpdateClient`, `DeleteClient`, `ListClientDependencies` | `apps/api/src/application/clients/` |
| Repositorios kysely | `KyselyClientRepository` (CRUD sobre `client`) y `KyselyClientLookupRepository` (búsqueda por nombre); ambos filtran por `clie_user_id` y por `clie_deleted_at IS NULL` | `apps/api/src/infrastructure/kysely/client-repository.ts`, `apps/api/src/infrastructure/kysely/client-lookup-repository.ts` |
| Contrato | Schemas zod de entrada y salida del contexto `clients` y mapa de errores declarados | `packages/contract/src/client/contracts.ts` |

## Las procedures del contexto `clients`

El contrato es la fuente del wire; el detalle de cada procedure (ruta,
input y output) está en el
[contrato RPC generado](../../api/rpc-contract.md#clients-6-procedures).

| Procedure | Qué hace | Caso de uso | Repo |
|---|---|---|---|
| `clients.list` | Lista los clientes del usuario, con filtro opcional por nombre | `ListClients` | `KyselyClientLookupRepository.searchByName` |
| `clients.get` | Lee un cliente por id | `GetClient` | `KyselyClientRepository.findById` |
| `clients.create` | Crea un cliente | `CreateClient` | `KyselyClientRepository.insert` |
| `clients.update` | Actualiza campos sueltos de un cliente | `UpdateClient` | `KyselyClientRepository.update` |
| `clients.remove` | Soft delete del cliente (`clie_deleted_at = NOW()`) | `DeleteClient` | `KyselyClientRepository.softDelete` |
| `clients.dependencies` | Lista las tareas del usuario que apuntan a ese cliente | `ListClientDependencies` | `KyselyTaskRepository.listByUser` |

> `clients.list` no usa `KyselyClientRepository.list` sino el repositorio de
> lookup: son el mismo `ILIKE` sobre `clie_name`, pero `list` no lo invoca
> ningún caso de uso (ver [hallazgos](data.md#hallazgos)).

## Dependencias

**Usa** (otras features y entidades de las que depende):

- **Tasks** — la tarea puede apuntar a un cliente (`task.task_clie_id`, FK a
  `client.clie_id`, `apps/api/src/infrastructure/kysely/migrations/002_tasks.ts`).
  Es la **única** dependencia que el chequeo de borrado lista.
- **Config (types/categories)** — `type_categories_client` es la tabla de
  join que asocia tipo + categoría + cliente (`tccl_clie_id`; `NULL` = fila
  global). La crea la misma migración que `client`
  (`apps/api/src/infrastructure/kysely/migrations/002_tasks.ts`) y la lee
  `KyselyTypeLookupRepository` para el formulario de tareas
  (`apps/api/src/infrastructure/kysely/type-lookup-repository.ts`).
- **Projects** — `project.proj_clie_id` es FK a `client(clie_id)`
  (`apps/api/src/infrastructure/kysely/migrations/011_projects.ts`).
- **Time (timer)** — `timer_run.timr_clie_id` apunta al cliente **sin FK**
  (`apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts`).
- **Finance (ingresos)** — `income`, `expense` y `transfer` **no** tienen
  columna de cliente: cuelgan de la cuenta (`inco_acco_id`,
  `apps/api/src/infrastructure/kysely/database.ts:IncomeTable`). Por eso el
  borrado no lista movimientos: no existe el vínculo.
- **Schedules** — `schedule.sche_acco_id` cuelga de la cuenta; tampoco tiene
  columna de cliente (`apps/api/src/infrastructure/kysely/database.ts:ScheduleTable`).

**Usada por**:

- **Tasks** — el tablero carga el padrón de clientes para el selector del
  drawer y para resolver el nombre que muestra la tarjeta
  (`apps/web/app/shared/composables/use-tasks.ts:load`, que llama a
  `apps/web/app/infrastructure/client/orpc-client.ts:listClients`).
- **Tasks (autocomplete)** — la API sirve `tasks.clients.search`
  (`ListClientsForSelector`, tope 50) sobre el mismo lookup de clientes, pero
  **el frontend no la usa**: el drawer de tarea recibe la lista completa.

## Hallazgos

- **El chequeo de dependencias es de la UI, no del servidor.** `clients.remove`
  borra el cliente sin preguntar por las tareas que lo referencian; la
  confirmación con la lista de dependencias vive en el drawer
  (`client-drawer.vue:requestDelete`). El detalle, con el comportamiento real,
  está en [flujos](flows.md).
- **El borrado no es idempotente en la práctica.** El puerto y el adaptador
  lo describen como idempotente, pero el `UPDATE` filtra por
  `clie_deleted_at IS NULL`: un segundo borrado del mismo cliente no
  encuentra fila y se responde 404 `CLIENT_NOT_FOUND`
  (`apps/api/src/infrastructure/kysely/client-repository.ts:softDelete`).
- **`ClientRepository.list` está implementado pero no se usa**: ningún caso
  de uso lo llama (`apps/api/src/domain/ports/client-repository.ts:list`).
- **El listado no está paginado y el filtro es local.** La pantalla pide
  `limit: 100` (el tope de `clientLimitSchema`) y filtra en el navegador
  (`apps/web/app/shared/composables/use-clients.ts:visibleClients`); el
  comentario del composable dice que la API topea la página en 50, pero la
  llamada pide 100. Un usuario con más de 100 clientes no ve el resto.
  *Open question (owner: producto):* ¿hace falta paginación o búsqueda en el
  servidor?
- **La procedure `clients.dependencies` no valida que el cliente exista**:
  devuelve `{dependencies: [], total: 0}` para un id desconocido o de otro
  usuario: filtra en memoria las tareas del usuario que lo referencian
  (`ListClientDependencies.execute`). Ver [flujos](flows.md).

## Ver también

- [Datos](data.md) — modelo de datos, diccionario y hallazgos de esquema.
- [Flujos](flows.md) — alta, edición y borrado con el chequeo de dependencias.
- [Contrato RPC](../../api/rpc-contract.md) — el namespace `clients` del wire.
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) ·
  [Autenticación](../../security/auth.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Tasks](../tasks/README.md) ·
  [Projects](../projects/README.md).
