---
title: Clients — flujos
owner: TBD
sources:
  - apps/web/app/ui/views/clients.vue
  - apps/web/app/ui/organisms/client-drawer.vue
  - apps/web/app/ui/molecules/client-card.vue
  - apps/web/app/shared/composables/use-clients.ts
  - apps/web/app/infrastructure/client/orpc-client.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/clients/clients-routes.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/clients/create-client.ts
  - apps/api/src/application/clients/update-client.ts
  - apps/api/src/application/clients/delete-client.ts
  - apps/api/src/application/clients/list-client-dependencies.ts
  - apps/api/src/application/clients/errors.ts
  - apps/api/src/infrastructure/kysely/client-repository.ts
  - packages/contract/src/client/contracts.ts
verified: 340e51f
status: current
---

# Flujos

## Dar de alta un cliente

El drawer decide qué hacer con el mismo evento `submit`: si hay un cliente
cargado edita, si no, crea (`apps/web/app/ui/views/clients.vue:submitClient`).
El botón "Guardar" está deshabilitado mientras el nombre esté vacío
(`client-drawer.vue:canSubmit`).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as ClientDrawer
    participant V as ClientsView
    participant C as useClients
    participant A as orpc-client.ts
    participant R as oRPC clients.create
    participant UC as CreateClient
    participant DB as PostgreSQL

    U->>D: "Nuevo cliente" (o el "+" de la grilla)
    D->>V: emit submit {name, email, phone}
    V->>C: add(values)
    C->>A: createClient(input)
    A->>R: POST /rpc/clients/create {json: {client_name, client_email, client_phone}}
    R->>R: requireUserId(context) — el userId sale de la sesión
    R->>UC: execute({userId, name, email, phone})
    UC->>UC: valida name (1-100 tras trim), email (<=254), phone (<=40)
    alt la validación falla
        UC-->>R: InvalidClientInput
        R-->>A: 400 {code: "INVALID_CLIENT_INPUT"}
    else ok
        UC->>DB: INSERT client (clie_id = gen_random_uuid(), clie_user_id, clie_updated_at = reloj de la app)
        DB-->>UC: fila creada
        UC-->>R: ClientRow
        R-->>A: 200 ClientWire (snake_case)
        A-->>C: Client (camelCase)
        C->>C: clients.value = [...clients, created]
        C-->>V: Client
        V->>D: close (la URL pierde drawer/edit)
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión válida | `requireUserId` (`apps/api/src/http/request-user.ts`) | 401 `UNAUTHORIZED` | El drawer muestra `clients.drawer.saveError` (`apps/web/app/ui/views/clients.vue:submitClient`) |
| Nombre vacío o de más de 100 caracteres; email inválido o de más de 254; teléfono de más de 40 | Contrato (`clientNameSchema`, `clientEmailSchema`, `clientPhoneSchema`) | 400 (validación del contrato) | El drawer muestra `clients.drawer.saveError`; el botón "Guardar" ya está deshabilitado si el nombre está vacío |
| Los mismos límites, si la llamada saltea el contrato (un caller directo al caso de uso) | `CreateClient.execute` | 400 `INVALID_CLIENT_INPUT` | Ídem |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` (el detalle no se filtra) | Ídem |

No hay reintentos ni clave de idempotencia: cada "Guardar" es un `POST` y el
frontend no reintenta.

## Editar un cliente

La edición es **parcial**: `undefined` significa "no tocar el campo" y
`null` significa "vaciarlo" (`apps/api/src/domain/ports/client-repository.ts:update`).
En esta pantalla los tres campos se envían siempre, así que un campo que el
usuario dejó en blanco se guarda como `null`
(`client-drawer.vue:onSubmit`).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as ClientDrawer
    participant V as ClientsView
    participant C as useClients
    participant A as orpc-client.ts
    participant R as oRPC clients.update
    participant UC as UpdateClient
    participant DB as PostgreSQL

    U->>V: editar desde la tarjeta
    V->>V: set({edit: id}) — el drawer abre con el cliente cargado
    U->>D: "Guardar"
    D->>V: emit submit {name, email, phone}
    V->>C: edit({id, ...values})
    C->>A: updateClient(input)
    A->>R: POST /rpc/clients/update {json: {client_id, client_name, client_email, client_phone}}
    R->>R: requireUserId(context)
    R->>UC: execute({userId, clientId, name, email, phone})
    UC->>UC: valida longitudes (name 1-100, email <=254, phone <=40)
    alt la validación falla
        UC-->>R: InvalidClientInput
        R-->>A: 400 {code: "INVALID_CLIENT_INPUT"}
    else ok
        UC->>DB: UPDATE client SET clie_name, clie_email, clie_phone, clie_updated_at WHERE clie_user_id, clie_id, clie_deleted_at IS NULL RETURNING *
        alt no hay fila (no existe, es de otro usuario o ya está borrado)
            DB-->>UC: no result
            UC-->>R: ClientNotFound
            R-->>A: 404 {code: "CLIENT_NOT_FOUND"}
        else ok
            DB-->>UC: fila actualizada
            UC-->>R: ClientRow
            R-->>A: 200 ClientWire
            A-->>C: Client
            C->>C: reemplaza el cliente por el devuelto
            V->>D: close (la URL pierde drawer/edit)
        end
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión | `requireUserId` | 401 `UNAUTHORIZED` | `clients.drawer.saveError` |
| Longitudes fuera de rango | Contrato (`clientNameSchema`, `clientEmailSchema`, `clientPhoneSchema`) | 400 (validación del contrato) | Ídem |
| Los mismos límites, si la llamada saltea el contrato | `UpdateClient.execute` | 400 `INVALID_CLIENT_INPUT` | Ídem |
| El cliente no existe, es de otro usuario o ya fue borrado | `KyselyClientRepository.update` no devuelve fila; `UpdateClient.execute` traduce el "no result" a `ClientNotFound` | 404 `CLIENT_NOT_FOUND` | Ídem |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` | Ídem |

> El caso de uso detecta el "no result" **por el texto del mensaje** del
> driver (`err.message.includes("no result")`), no por un tipo de error:
> un cambio en el mensaje del driver rompería la traducción a 404.

## Borrar un cliente (con el chequeo de dependencias)

Qué hace el código de verdad: **el borrado no lo frena el servidor**.
`clients.remove` hace el soft delete siempre; el chequeo de dependencias es
**de la UI**: el drawer pide las dependencias antes de mostrar la
confirmación y lista los títulos de las tareas que quedan apuntando al
cliente (`apps/web/app/ui/organisms/client-drawer.vue:requestDelete`).

Lo que el chequeo lista son **solo tareas**: en la base el único link a
`client` que el caso de uso consulta es `task_clie_id`; ingresos, gastos,
transferencias y reglas recurrentes no tienen columna de cliente
(`apps/api/src/application/clients/list-client-dependencies.ts`).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as ClientDrawer
    participant V as ClientsView
    participant C as useClients
    participant A as orpc-client.ts
    participant RD as oRPC clients.dependencies
    participant UC as ListClientDependencies
    participant DB as PostgreSQL
    participant RR as oRPC clients.remove
    participant UC2 as DeleteClient

    U->>V: click en la papelera de la tarjeta
    V->>V: set({edit: id, delete: "1"}) — el drawer abre en modo confirmación
    V->>D: startInDeleteConfirm = true
    D->>C: dependencies(id) (prop loadDependencies)
    C->>A: listClientDependencies(id)
    A->>RD: POST /rpc/clients/dependencies {json: {client_id}}
    RD->>RD: requireUserId(context)
    RD->>UC: execute({userId, clientId})
    UC->>DB: taskRepository.listByUser(userId) — todas las tareas no borradas
    DB-->>UC: TaskRow[]
    UC->>UC: filtra en memoria las que tienen ese clientId
    UC-->>RD: {dependencies: [{taskId, taskTitle}], total}
    RD-->>A: 200 {dependencies, total}
    A-->>C: dependencias
    C-->>D: dependencias
    alt la carga de dependencias falla
        D->>D: dependenciesError = true — el drawer queda en modo confirmación, con el error
        D->>D: el botón de confirmar queda deshabilitado
        D->>D: muestra clients.drawer.dependenciesError
    else ok
        D->>D: mode = "confirm" — lista los títulos de las tareas
        U->>D: "Confirmar"
        D->>V: emit remove(id)
        V->>C: deleteClient(id)
        C->>A: removeClient(id)
        A->>RR: POST /rpc/clients/remove {json: {client_id}}
        RR->>RR: requireUserId(context)
        RR->>UC2: execute({userId, clientId})
        UC2->>DB: UPDATE client SET clie_deleted_at = now WHERE clie_user_id, clie_id, clie_deleted_at IS NULL RETURNING *
        alt no hay fila (no existe, es de otro usuario o ya estaba borrado)
            DB-->>UC2: no result
            UC2-->>RR: ClientNotFound
            RR-->>A: 404 {code: "CLIENT_NOT_FOUND"}
        else ok
            DB-->>UC2: fila con clie_deleted_at
            UC2-->>RR: ClientRow
            RR-->>A: 200 {ok: true}
            A-->>C: void
            C->>C: quita el cliente del array local
            V->>D: close (la URL pierde drawer/edit/delete)
        end
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión | `requireUserId` (en `dependencies` o en `remove`) | 401 `UNAUTHORIZED` | El drawer muestra `clients.deleteError` (`apps/web/app/ui/views/clients.vue:removeClient`); si falla al **cargar** las dependencias, el mensaje es `clients.drawer.dependenciesError` y el borrado queda bloqueado |
| Falla la carga de dependencias (red o backend) | `client-drawer.vue:requestDelete` (el `catch`) | — | `dependenciesError = true`: **el botón de confirmar queda deshabilitado**, porque no se puede afirmar que el cliente no tenga nada colgado |
| El cliente no existe, es de otro usuario o ya fue borrado | `KyselyClientRepository.softDelete` no devuelve fila; `DeleteClient.execute` traduce el "no result" a `ClientNotFound` | 404 `CLIENT_NOT_FOUND` | `clients.deleteError` |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` | Ídem |

Observaciones:

- **El borrado es del lado del cliente, no del servidor.** Una llamada
  directa a `clients.remove` borra el cliente aunque tenga tareas asignadas.
  El "chequeo" real es la UI pidiéndole al usuario que confirme con la
  lista a la vista.
- **Un segundo borrado del mismo cliente devuelve 404**, no un éxito
  idempotente: el `UPDATE` filtra por `clie_deleted_at IS NULL`
  (`apps/api/src/infrastructure/kysely/client-repository.ts:softDelete`).
- **Las dependencias se calculan cargando todas las tareas del usuario** y
  filtrando en memoria (`ListClientDependencies.execute`): el costo de la
  operación es el del listado completo de tareas, no el de las tareas de ese
  cliente.
- **`clients.dependencies` no valida que el cliente exista**: para un id
  inexistente o de otro usuario devuelve `{dependencies: [], total: 0}`, y
  la UI lo muestra como "sin dependencias".
- **Después del soft delete, las tareas siguen apuntando al cliente**
  (`task_clie_id` no se toca y la fila de `client` no se borra). Como el
  listado de clientes excluye los borrados, la tarjeta de la tarea deja de
  mostrar el nombre del cliente (`apps/web/app/ui/views/tasks.vue:clientName`
  devuelve `null`) y el selector del drawer de tarea pierde la opción.
  > Inferred: el selector queda sin la opción correspondiente porque el
  > `<select>` se arma con la lista de clientes que llega por prop
  > (`apps/web/app/ui/organisms/task-drawer.vue`).
- No hay reintentos, ni clave de idempotencia, ni timeout explícito: el
  borrado es un `POST` y, si falla, el cliente sigue en la lista.

## Ver también

- [README](README.md) · [Datos](data.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Autenticación](../../security/auth.md) ·
  [Contrato RPC](../../api/rpc-contract.md).
