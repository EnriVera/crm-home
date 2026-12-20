---
title: Feature — proyectos (C4 nivel 3)
owner: TBD
sources:
  - apps/api/src/application/projects/**
  - apps/api/src/http/project/**
  - apps/api/src/domain/ports/project-repository.ts
  - apps/api/src/domain/types.ts
  - apps/api/src/infrastructure/kysely/project-repository.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/request-user.ts
  - packages/contract/src/project/**
  - apps/web/app/domain/project/**
  - apps/web/app/infrastructure/project/**
  - apps/web/app/shared/composables/use-projects.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/web/app/router/routes.ts
verified: 340e51f
status: current
---

# Proyectos

## Qué hace

La feature de **proyectos** agrupa tareas con un objetivo y, opcionalmente,
un cliente (`docs/PRD-v5.md` §8.1). Da de alta, consulta, edita, archiva,
borra lógicamente y reordena la entidad `project`, que es la que más
identificadores de negocio carga: una **clave** de 2 a 5 letras mayúsculas
(`proj_key`) que es el prefijo del identificador de cada tarea del proyecto
(`<KEY>-<n>`) y un **contador** (`proj_next_number`) que reparte ese
sufijo.

La superficie completa del namespace son **siete procedimientos oRPC** bajo
`/rpc/projects/*` (`packages/contract/src/project/contracts.ts:projectsContract`,
servidos en `apps/api/src/http/rpc-server.ts:createRpcServer`):

| Procedimiento | Qué hace | Caso de uso |
|---|---|---|
| `list` | Lista los proyectos del usuario, con búsqueda por nombre/clave y filtro opcional por estado | `apps/api/src/application/projects/list-projects.ts:ListProjects` |
| `get` | Lee un proyecto por id | `apps/api/src/application/projects/get-project.ts:GetProject` |
| `create` | Crea un proyecto (siempre en `planned`) | `apps/api/src/application/projects/create-project.ts:CreateProject` |
| `update` | Actualiza parcialmente un proyecto | `apps/api/src/application/projects/update-project.ts:UpdateProject` |
| `archive` | Pasa el proyecto a `canceled` sin borrar nada | `apps/api/src/application/projects/archive-project.ts:ArchiveProject` |
| `remove` | Borra lógicamente el proyecto (`proj_deleted_at`) | `apps/api/src/application/projects/remove-project.ts:RemoveProject` |
| `reorder` | Escribe el orden manual de los proyectos que se mueven | `apps/api/src/application/projects/reorder-projects.ts:ReorderProjects` |

> Inferred: el namespace existe como entrega parcial de PRD-v5: la API, el
> contrato, el repositorio y el composable del frontend están escritos y
> probados, pero **falta la pantalla**. `apps/web/app/router/routes.ts:routes`
> no declara ninguna ruta `/projects` y `apps/web/app/ui/views/` no tiene una
> vista de proyectos; el único archivo que importa `useProjects()` es su
> propio test (`apps/web/tests/unit/use-projects.test.ts`). El motivo es que
> la unidad de frontend del PRD-v5 todavía no está entregada.

## Quién la usa

El **usuario autenticado** (el freelancer de la cuenta), a través del cliente
oRPC de `apps/web`: la cookie de sesión httpOnly viaja con
`credentials: "include"` (`apps/web/app/shared/vendor/orpc/client.ts:callProjects`)
y la API resuelve el `userId` desde la sesión
(`apps/api/src/http/request-user.ts:requireUserId`), nunca desde un header.

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    user(["Usuario autenticado<br/>freelancer"])
    subgraph web["apps/web — Nuxt 4 (SPA)"]
        comp["useProjects()<br/>composable"]
        adapter["orpc-project.ts<br/>adapter + mapeo wire→dominio"]
        vendor["callProjects()<br/>cliente oRPC"]
    end
    subgraph contract["packages/contract"]
        schemas["project/contracts.ts<br/>zod + router projects"]
    end
    subgraph api["apps/api — Nitro 3"]
        routes["project-routes.ts<br/>7 procedimientos oRPC"]
        usecases["casos de uso<br/>list/get/create/update<br/>archive/remove/reorder"]
        port["ProjectRepository<br/>puerto de dominio"]
        kysely["KyselyProjectRepository"]
    end
    pg[("PostgreSQL 17<br/>tabla project")]
    user --> comp
    comp --> adapter
    adapter --> vendor
    vendor -->|"RPCLink /rpc/projects/*"| routes
    schemas -.->|"validación de entrada y salida"| routes
    schemas -.->|"tipos del wire"| adapter
    routes --> usecases
    usecases --> port
    port --> kysely
    kysely -->|"SQL (Kysely)"| pg
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `projectsContract` | Fuente única de los schemas de entrada/salida y del router del namespace; declara los errores con su status | `packages/contract/src/project/contracts.ts:projectsContract` |
| `createProjectProcedures` | Traduce el input del contrato a los casos de uso y mapea la fila a la forma del wire | `apps/api/src/http/project/project-routes.ts:createProjectProcedures` |
| `ListProjects` … `ReorderProjects` | Los siete casos de uso: validación, normalización de la clave, unicidad, borrado lógico y orden manual | `apps/api/src/application/projects/*.ts` |
| `ProjectRepository` | Puerto de dominio: toda lectura y escritura filtra por `userId` | `apps/api/src/domain/ports/project-repository.ts:ProjectRepository` |
| `KyselyProjectRepository` | Adaptador del puerto sobre la tabla `project` (Kysely + Postgres 17) | `apps/api/src/infrastructure/kysely/project-repository.ts:KyselyProjectRepository` |
| `useProjects()` | Estado de la lista en el frontend: filtro, búsqueda, y las siete mutaciones | `apps/web/app/shared/composables/use-projects.ts:useProjects` |
| Adaptador `orpc-project.ts` | Único lugar que habla con la API sobre proyectos; mapea `proj_*` (snake_case) a `camelCase` del dominio | `apps/web/app/infrastructure/project/orpc-project.ts:listProjects` |

> Inferred: el mapeo `proj_*` → `camelCase` vive en el adaptador y no en el
> composable porque el wire es snake_case y el dominio del frontend es
> camelCase (`apps/web/app/domain/project/entities.ts`, comentario de
> cabecera): la frontera entre los dos vocabularios es un solo archivo.

## Dependencias

### Usa

- **Contrato compartido** — `packages/contract/src/project/contracts.ts`:
  los schemas de entrada y salida y el mapa de errores del namespace. La API
  no re-declara los schemas (los importa) y el frontend no re-declara los
  tipos del wire (los importa).
- **Autenticación / sesión** — `apps/api/src/http/request-user.ts:requireUserId`:
  cada procedimiento exige sesión y usa el `userId` resuelto del contexto.
- **Tabla `user`** — `proj_user_id` referencia `user(user_id)`
  (`apps/api/src/infrastructure/kysely/migrations/011_projects.ts:up`). Es el
  aislamiento multi-tenant: el repositorio **siempre** filtra por
  `proj_user_id` y por `proj_deleted_at IS NULL`.
- **Tabla `client`** — `proj_clie_id` referencia `client(clie_id)`
  (misma migración); el cliente es opcional.
- **PostgreSQL** — vía Kysely (`apps/api/src/infrastructure/kysely/project-repository.ts`).
- **Módulo `tasks`** — solo por intención, no por código: la clave del
  proyecto es el prefijo del identificador de sus tareas (`<KEY>-<n>`,
  D-v5-6) y `proj_next_number` es el contador que reparte ese sufijo. Hoy
  la tabla `task` (`apps/api/src/infrastructure/kysely/migrations/002_tasks.ts:up`)
  **no tiene ninguna columna ni FK hacia `project`**, y ningún caso de uso de
  `tasks` lee la tabla `project`. La relación es intención de producto, no
  esquema: ver [Hallazgos](data.md#hallazgos).

### Usada por

- **Frontend** — `apps/web/app/shared/composables/use-projects.ts` y
  `apps/web/app/infrastructure/project/orpc-project.ts` (los dos únicos
  consumidores del namespace).
- **Ningún otro módulo del backend**: la tabla `project` solo se toca desde
  `apps/api/src/infrastructure/kysely/project-repository.ts`.

## Ver también

- [Modelo de datos](data.md) · [Estados](states.md) · [Flujos](flows.md)
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) ·
  [Contexto (C4 nivel 1)](../../architecture/c4-context.md)
- [Autenticación y autorización](../../security/auth.md) ·
  [Clasificación de datos](../../security/data-classification.md)
- [Errores de la API](../../operations/errors.md) (tabla de `code` → status)
- ADRs: [0003 — Contrato primero (oRPC)](../../adr/0003-contrato-primero-orpc.md) ·
  [0005 — Kysely con migraciones escritas a mano](../../adr/0005-kysely-migraciones-manuales.md)

> El glosario de dominio (`docs/glossary.md`) lo escribe el mismo plan de
> documentación; este documento no lo enlaza para no apuntar a un archivo que
> todavía no existe.
