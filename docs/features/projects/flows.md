---
title: Feature — proyectos: flujos
owner: TBD
sources:
  - apps/api/src/http/project/project-routes.ts
  - apps/api/src/application/projects/**
  - apps/api/src/infrastructure/kysely/project-repository.ts
  - apps/api/src/domain/ports/transaction-manager.ts
  - packages/contract/src/project/contracts.ts
  - apps/web/app/infrastructure/project/orpc-project.ts
  - apps/web/app/shared/composables/use-projects.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/request-user.ts
verified: 340e51f
status: current
---

# Flujos — proyectos

Los cuatro flujos que importan, más el quinto que los completa (el borrado
lógico). El transporte es oRPC: el cliente llama
`POST /rpc/projects/<procedimiento>` con el cuerpo
`{ json: <input> }` (`apps/web/app/shared/vendor/orpc/client.ts:callProjects`
y `RPC_PREFIX` en `apps/api/src/http/rpc-server.ts`). El protocolo RPC
responde **200** también para las operaciones de escritura; los errores
llevan su propio status.

Errores comunes a todos los flujos (no se repiten en cada diagrama):

| Situación | Status | `code` | Dónde se decide |
|---|---|---|---|
| Sin sesión | 401 | `UNAUTHORIZED` | `apps/api/src/http/request-user.ts:requireUserId` → `apps/api/src/http/error-mapping.ts:STATUS_BY_CODE` |
| Input que no pasa el schema | 400 | `VALIDATION_ERROR` | El `BAD_REQUEST` del framework se renombra en `apps/api/src/http/rpc-server.ts:toApiError` |
| Regla de negocio del caso de uso | 400 | `INVALID_PROJECT_INPUT` | `apps/api/src/application/projects/errors.ts:InvalidProjectInput` |
| La clave ya la tiene otro proyecto del usuario | 409 | `PROJECT_KEY_TAKEN` | `apps/api/src/application/projects/errors.ts:ProjectKeyTaken` |
| El proyecto no existe, está borrado o es de otro usuario | 404 | `PROJECT_NOT_FOUND` | `apps/api/src/application/projects/errors.ts:ProjectNotFound` |

## Crear un proyecto

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant W as orpc-project.ts
    participant API as project-routes.ts
    participant UC as CreateProject
    participant R as KyselyProjectRepository
    participant DB as PostgreSQL
    U->>W: createProject({name, key, ...})
    W->>API: POST /rpc/projects/create
    API->>API: zod: createProjectInputSchema
    alt input inválido (nombre, clave, fechas, color, icono, tarifa)
        API-->>W: 400 VALIDATION_ERROR
    else input válido
        API->>API: requireUserId(context)
        alt sin sesión
            API-->>W: 401 UNAUTHORIZED
        else con sesión
            API->>UC: execute({userId, name, key, ...})
            UC->>UC: trim + validaciones (nombre 1-100, key, descripción, icono, tarifa)
            UC->>R: findByKey({userId, key})
            R->>DB: SELECT ... proj_user_id = ? AND proj_key = ? AND proj_deleted_at IS NULL
            DB-->>R: fila o vacío
            alt la clave ya está tomada
                UC-->>API: ProjectKeyTaken
                API-->>W: 409 PROJECT_KEY_TAKEN
            else clave libre
                UC->>R: nextOrder({userId})
                R->>DB: SELECT COALESCE(MAX(proj_order), -1) + 1
                DB-->>R: order
                UC->>R: insert({... status: "planned", order})
                R->>DB: INSERT ... RETURNING *
                alt violación de unicidad (23505, dos altas simultáneas)
                    R-->>UC: ProjectKeyConflictError
                    UC-->>API: ProjectKeyTaken
                    API-->>W: 409 PROJECT_KEY_TAKEN
                else insert correcto
                    DB-->>R: fila
                    R-->>UC: ProjectRow
                    UC-->>API: ProjectRow
                    API-->>W: 200 con el proyecto completo
                end
            end
        end
    end
```

Notas:

- La clave se normaliza antes de validarse (`trim` + `toUpperCase`), así que
  el cliente puede mandar `"web"` y se guarda `"WEB"`
  (`apps/api/src/application/projects/project-key.ts:normalizeProjectKey`).
- El estado no se elige: `CreateProject` escribe siempre `"planned"`.
- La reserva del orden y el `INSERT` **no** comparten transacción: dos altas
  simultáneas pueden obtener el mismo `proj_order` (el orden es
  `DOUBLE PRECISION` y no tiene unicidad). El desempate lo hace el nombre
  (`ORDER BY proj_order, proj_name`).
- No hay idempotencia: dos llamadas iguales crean dos proyectos distintos
  (la clave es lo único que evita el duplicado, con 409).

## Actualizar un proyecto

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant W as orpc-project.ts
    participant API as project-routes.ts
    participant UC as UpdateProject
    participant R as KyselyProjectRepository
    participant DB as PostgreSQL
    U->>W: updateProject({id, ...campos})
    W->>API: POST /rpc/projects/update
    API->>API: zod: updateProjectInputSchema (strict)
    alt input inválido o campo desconocido (por ejemplo proj_key)
        API-->>W: 400 VALIDATION_ERROR
    else input válido
        API->>API: requireUserId(context)
        API->>UC: execute({userId, projectId, ...campos})
        UC->>UC: valida nombre, descripción, icono y tarifa si vienen
        UC->>R: update({userId, projectId, ...campos})
        R->>DB: UPDATE project SET ... WHERE proj_user_id = ? AND proj_id = ? AND proj_deleted_at IS NULL RETURNING *
        alt no se actualizó ninguna fila (no existe, está borrado o es de otro usuario)
            DB-->>R: sin filas
            R-->>UC: error "no result"
            UC-->>API: ProjectNotFound
            API-->>W: 404 PROJECT_NOT_FOUND
        else fila actualizada
            DB-->>R: fila
            R-->>UC: ProjectRow
            UC-->>API: ProjectRow
            API-->>W: 200 con el proyecto completo
        end
    end
```

Notas:

- El update es **parcial y distingue tres casos**: campo ausente = no
  tocar, `null` = limpiar, valor = escribir. La distinción la hace el
  repositorio con `!== undefined`
  (`apps/api/src/infrastructure/kysely/project-repository.ts:KyselyProjectRepository.update`).
- La clave **no** se puede cambiar: `updateProjectInputSchema` es `.strict()`
  y no declara `proj_key`, así que mandarla es un 400.
- `proj_status` pasa por la validación del enum, pero **no hay guarda de
  transición**: cualquier estado puede ir a cualquier otro
  ([estados](states.md#ciclo-de-vida)).
- Un proyecto de otro usuario es indistinguible de uno inexistente: la
  respuesta es 404 en ambos casos, nunca 403.

## Archivar un proyecto

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant W as orpc-project.ts
    participant API as project-routes.ts
    participant UC as ArchiveProject
    participant R as KyselyProjectRepository
    participant DB as PostgreSQL
    U->>W: archiveProject(id)
    W->>API: POST /rpc/projects/archive
    API->>API: zod: archiveProjectInputSchema
    API->>API: requireUserId(context)
    API->>UC: execute({userId, projectId})
    UC->>R: update({userId, projectId, status: "canceled"})
    R->>DB: UPDATE project SET proj_status = 'canceled', proj_updated_at = NOW() WHERE ... RETURNING *
    alt no se actualizó ninguna fila
        DB-->>R: sin filas
        R-->>UC: error "no result"
        UC-->>API: ProjectNotFound
        API-->>W: 404 PROJECT_NOT_FOUND
    else fila actualizada
        DB-->>R: fila (status = canceled)
        R-->>UC: ProjectRow
        UC-->>API: ProjectRow
        API-->>W: 200 con el proyecto archivado
    end
```

Notas:

- Archivar **no borra nada**: la fila, sus tareas y su clave siguen ahí; solo
  cambia `proj_status` a `canceled`.
- El proyecto archivado **sigue apareciendo** en `list` (el filtro de la
  consulta es `proj_deleted_at IS NULL`, no el estado) y el frontend lo
  mantiene en la lista (`useProjects.archive` reemplaza el elemento en el
  array, no lo quita).
- Archivar es idempotente: archivar dos veces vuelve a escribir `canceled`.
- Es reversible: un `update` con `proj_status = "active"` lo devuelve a
  juego.

## Quitar un proyecto (borrado lógico)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant W as orpc-project.ts
    participant API as project-routes.ts
    participant UC as RemoveProject
    participant R as KyselyProjectRepository
    participant DB as PostgreSQL
    U->>W: removeProject(id)
    W->>API: POST /rpc/projects/remove
    API->>API: zod: removeProjectInputSchema
    API->>API: requireUserId(context)
    API->>UC: execute({userId, projectId})
    UC->>R: softDelete({userId, projectId})
    R->>DB: UPDATE project SET proj_deleted_at = NOW() WHERE proj_user_id = ? AND proj_id = ? AND proj_deleted_at IS NULL RETURNING *
    alt no se actualizó ninguna fila
        DB-->>R: sin filas
        R-->>UC: error "no result"
        UC-->>API: ProjectNotFound
        API-->>W: 404 PROJECT_NOT_FOUND
    else fila actualizada
        DB-->>R: fila
        R-->>UC: ProjectRow
        UC-->>API: ProjectRow
        API-->>W: 200 con { ok: true }
    end
```

Notas:

- Es el único procedimiento que **no** devuelve la entidad: la salida del
  contrato es `okOutputSchema` (`{ ok: true }`).
- La fila no desaparece de la tabla: el `proj_deleted_at` la oculta de todas
  las lecturas de la feature y **libera su clave**, porque
  `uq_project_user_key` es un índice parcial.

## Reordenar los proyectos

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant W as orpc-project.ts
    participant API as project-routes.ts
    participant UC as ReorderProjects
    participant R as KyselyProjectRepository
    participant TX as TransactionManager
    participant DB as PostgreSQL
    U->>W: reorderProjects([{id, order}, ...])
    W->>API: POST /rpc/projects/reorder
    API->>API: zod: reorderProjectsInputSchema (array, min 1)
    API->>API: requireUserId(context)
    API->>UC: execute({userId, orders})
    UC->>R: list({userId, search: ""})
    R->>DB: SELECT ... WHERE proj_user_id = ? AND proj_deleted_at IS NULL
    DB-->>R: proyectos del usuario
    alt algún id no es del usuario (o no existe, o está borrado)
        UC-->>API: ProjectNotFound
        API-->>W: 404 PROJECT_NOT_FOUND
    else todos los ids son conocidos
        UC->>TX: run(async trx => ...)
        loop por cada proyecto que se mueve
            UC->>R: setOrder({userId, projectId, order, trx})
            R->>DB: UPDATE project SET proj_order = ?, proj_updated_at = NOW() WHERE ...
        end
        TX-->>UC: commit (o rollback si algo falla)
        UC-->>API: filas actualizadas
        API-->>W: 200 con los proyectos movidos
    end
```

Notas:

- El reordenamiento es **parcial**: el cliente manda solo los proyectos que
  se mueven; el resto conserva su lugar. El contrato exige al menos un
  elemento (`reorderProjectsInputSchema` es un array con `.min(1)`).
- La validación de los ids ocurre **antes** de escribir: un reordenamiento
  parcial aplicado a medias dejaría la lista en un estado que el usuario no
  pidió (`apps/api/src/application/projects/reorder-projects.ts:ReorderProjects.execute`).
- La escritura va dentro de una transacción (`TransactionManager.run`): se
  escribe todo o nada.
- `proj_order` admite fracciones (`DOUBLE PRECISION`), que es lo que permite
  insertar un proyecto entre dos filas con una sola escritura; el contrato no
  restringe el valor más allá de `z.number()`.
- El frontend **no reordena localmente**: `useProjects.reorder` reemplaza en
  el array solo los proyectos que devuelve la API.

## Fallos y reintentos

- **Sin reintentos automáticos**: no hay cola ni job de reintento para este
  namespace; el reintento es del cliente.
- **Fallo parcial**: el único camino con escritura parcial es `create`
  (`nextOrder` + `INSERT`, sin transacción); `reorder` sí es transaccional.
- **Errores de la base**: un error que no sea de dominio (por ejemplo un
  SQLSTATE) se responde como 500 genérico, sin filtrar el detalle del motor
  (`apps/api/src/http/error-mapping.ts`).
