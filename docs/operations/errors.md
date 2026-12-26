---
title: Catálogo de errores
owner: TBD
sources:
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/http/error-mapping.test.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/webhooks/ses-events.ts
  - apps/api/src/domain/errors.ts
  - apps/api/src/application/tasks/errors.ts
  - apps/api/src/application/clients/errors.ts
  - apps/api/src/application/types/errors.ts
  - apps/api/src/application/categories/errors.ts
  - apps/api/src/application/config/errors.ts
  - apps/api/src/application/incomes/errors.ts
  - apps/api/src/application/expenses/errors.ts
  - apps/api/src/application/transfers/errors.ts
  - apps/api/src/application/schedules/errors.ts
  - apps/api/src/application/accounts/errors.ts
  - apps/api/src/application/projects/errors.ts
  - apps/api/src/application/timers/errors.ts
  - apps/api/src/application/auth/errors.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/constants.ts
  - apps/api/src/domain/timers/errors.ts
  - packages/contract/src/shared/errors/index.ts
  - packages/contract/src/auth/contracts.ts
verified: 340e51f
status: current
---

# Catálogo de errores

## La forma de la respuesta

Toda procedure oRPC responde los errores con un envelope plano, el mismo
para todos los módulos (`apps/api/src/http/rpc-server.ts`, plugin
`apiErrorEnvelopePlugin`):

```json
{ "defined": true, "code": "TASK_NOT_FOUND", "status": 404, "message": "Task not found" }
```

- `code` es el identificador estable del error: es lo que el cliente debe
  usar para reaccionar.
- `status` es el status HTTP.
- `message` es el mensaje del error de dominio. Para un error inesperado se
  reemplaza por `"Internal Server Error"` y el detalle real (SQLSTATE, nombre
  de relación o de constraint) **no** se filtra: queda en el log del servidor
  (`apps/api/src/http/error-mapping.ts`, rama final de
  `mapDomainErrorToStatus`).

El status sale de una tabla explícita `code → status`
(`STATUS_BY_CODE` en `apps/api/src/http/error-mapping.ts`). Esa tabla es
también la allow-list: un `code` que no está en ella **no** es un error de
dominio y se responde `500 INTERNAL_SERVER_ERROR`.

## Errores de dominio

> La columna "¿Reintentable?" no es una política declarada por el código: el
> repo no declara reintentos a nivel HTTP. Es una lectura operativa, marcada
> como tal en cada fila.

| Código | HTTP | Causa | Qué ve el usuario | ¿Reintentable? | Se levanta en |
|---|---|---|---|---|---|
| `UNAUTHORIZED` | 401 | No hay cookie de sesión válida o la sesión no habilita la operación | `message: "Authentication required"` | no | `apps/api/src/http/request-user.ts:22` (`requireUserId`), `apps/api/src/domain/errors.ts` (`Unauthorized`) |
| `TASK_NOT_FOUND` | 404 | La tarea no existe o no es del usuario | `message: "Task not found"` | no | `apps/api/src/application/tasks/errors.ts` (`TaskNotFound`) |
| `TASK_STATE_NOT_FOUND` | 404 | El estado del tablero no existe | `message: "Task state not found"` | no | `apps/api/src/application/tasks/errors.ts` (`TaskStateNotFound`) |
| `CLIENT_NOT_FOUND` | 404 | El cliente no existe o no es del usuario | `message: "Client not found"` | no | `apps/api/src/application/clients/errors.ts` (`ClientNotFound`) |
| `CATEGORY_NOT_FOUND` | 404 | La categoría no existe | `message: "Category not found"` | no | `apps/api/src/application/categories/errors.ts` (`CategoryNotFound`) |
| `TYPE_NOT_FOUND` | 404 | El tipo no existe | `message: "Type not found"` | no | `apps/api/src/application/types/errors.ts` (`TypeNotFound`) |
| `INCOME_NOT_FOUND` | 404 | El ingreso no existe | `message: "Income not found"` | no | `apps/api/src/application/incomes/errors.ts` (`IncomeNotFound`) |
| `EXPENSE_NOT_FOUND` | 404 | El gasto no existe | `message: "Expense not found"` | no | `apps/api/src/application/expenses/errors.ts` (`ExpenseNotFound`) |
| `TRANSFER_NOT_FOUND` | 404 | La transferencia no existe | `message: "Transfer not found"` | no | `apps/api/src/application/transfers/errors.ts` (`TransferNotFound`) |
| `SCHEDULE_NOT_FOUND` | 404 | La regla de cobro recurrente no existe | `message: "Schedule not found"` | no | `apps/api/src/application/schedules/errors.ts` (`ScheduleNotFound`) |
| `TIMER_NOT_FOUND` | 404 | La corrida del timer no existe | `message: "Timer not found"` | no | `apps/api/src/application/timers/errors.ts` (`TimerNotFound`) |
| `ACCOUNT_NOT_FOUND` | 404 | La cuenta no existe | `message: "Account not found"` | no | `apps/api/src/application/accounts/errors.ts` (`AccountNotFound`) |
| `PROJECT_NOT_FOUND` | 404 | El proyecto no existe | `message: "Project not found"` | no | `apps/api/src/application/projects/errors.ts` (`ProjectNotFound`) |
| `INVALID_CLIENT_INPUT` | 400 | La entrada del cliente no es válida | `message` con el detalle que armó el caso de uso | no | `apps/api/src/application/clients/errors.ts` (`InvalidClientInput`) |
| `INVALID_CATEGORY_INPUT` | 400 | La entrada de la categoría no es válida | `message` con el detalle | no | `apps/api/src/application/categories/errors.ts` |
| `INVALID_TYPE_INPUT` | 400 | La entrada del tipo no es válida | `message` con el detalle | no | `apps/api/src/application/types/errors.ts` |
| `INVALID_CURRENCY_INPUT` | 400 | La entrada de la moneda no es válida | `message` con el detalle | no | `apps/api/src/application/config/errors.ts` |
| `INVALID_INCOME_INPUT` | 400 | La entrada del ingreso no es válida (monto, fecha, cuenta o categoría) | `message` con el detalle (p. ej. `"monto inválido"`) | no | `apps/api/src/application/incomes/errors.ts` |
| `INVALID_EXPENSE_INPUT` | 400 | La entrada del gasto no es válida | `message` con el detalle | no | `apps/api/src/application/expenses/errors.ts` |
| `INVALID_TRANSFER_INPUT` | 400 | La entrada de la transferencia no es válida | `message` con el detalle | no | `apps/api/src/application/transfers/errors.ts` |
| `INVALID_SCHEDULE_INPUT` | 400 | La entrada de la regla recurrente no es válida | `message` con el detalle | no | `apps/api/src/application/schedules/errors.ts` |
| `INVALID_TIMER_INPUT` | 400 | La entrada del timer no es válida | `message` con el detalle (p. ej. `"título inválido"`) | no | `apps/api/src/application/timers/errors.ts` |
| `INVALID_ACCOUNT_INPUT` | 400 | La entrada de la cuenta no es válida | `message` con el detalle | no | `apps/api/src/application/accounts/errors.ts` |
| `INVALID_PROJECT_INPUT` | 400 | La entrada del proyecto no es válida (incluye el formato de la clave) | `message` con el detalle | no | `apps/api/src/application/projects/errors.ts` |
| `INVALID_THEME` | 400 | El tema pedido no es `light`, `dark` ni `system` | `message: "Invalid theme setting: <valor>"` | no | `apps/api/src/application/auth/update-theme.ts:31` (`InvalidThemeError`) |
| `INVALID_PROFILE` | 400 | El perfil no es válido (nombre vacío o demasiado largo) | `message` con el detalle | no | `apps/api/src/application/auth/update-profile.ts:90` (`InvalidProfileError`) |
| `INVALID_KANBAN_ORDER` | 409 | El orden del kanban no es válido (posición duplicada o fuera de rango) | `message: "Invalid kanban order"` | no | `apps/api/src/application/tasks/errors.ts` (`InvalidKanbanOrder`) |
| `INVALID_STATE_TRANSITION` | 409 | La transición de estado no está permitida | `message: "Invalid state transition"` | no | `apps/api/src/application/tasks/errors.ts` (`InvalidStateTransition`) |
| `TIMER_ALREADY_RUNNING` | 409 | Ya hay una corrida abierta para el usuario (índice parcial único de la migración `009`) | `message: "A timer is already running for this user"` | no (el caso de uso reintenta cerrando la corrida) | `apps/api/src/domain/timers/errors.ts` (`TimerAlreadyRunningError`) |
| `PROJECT_KEY_TAKEN` | 409 | La clave del proyecto ya la tiene otro proyecto del mismo usuario | `message: "Project key already taken"` | no | `apps/api/src/application/projects/errors.ts` (`ProjectKeyTaken`) |
| `RATE_LIMITED` | 429 | Se pidió un código OTP más de `RATE_LIMIT_MAX_ATTEMPTS` (3) veces dentro de `RATE_LIMIT_WINDOW_MS` (1 hora) | `message: "Rate limit exceeded"` | sí, después de la ventana | `apps/api/src/application/auth/errors.ts` (`RateLimitedError`), lanzado en `apps/api/src/application/auth/request-otp.ts:53` |

## Errores que no son de dominio

| Código | HTTP | Causa | Qué ve el usuario | ¿Reintentable? | Se levanta en |
|---|---|---|---|---|---|
| `VALIDATION_ERROR` | 400 | El input no pasó el schema del contrato, o el body no se pudo parsear | `message: "Validation failed"` | no | `apps/api/src/http/rpc-server.ts` (`toApiError`: `BAD_REQUEST` de oRPC y `SyntaxError`) |
| `HTTP_ERROR` | el del `HTTPError` de h3 | Error de h3 que no es de validación (p. ej. método no permitido en un handler h3) | `message` del error de h3 | depende del caso | `apps/api/src/http/error-mapping.ts` (`HTTPError.isError`) |
| `METHOD_NOT_SUPPORTED` | 405 | Se pidió con un método que la procedure no declara (p. ej. `POST` a una procedure `GET`) | envelope de oRPC con `code: "METHOD_NOT_SUPPORTED"` | no | plugin `StrictGetMethodPlugin` de oRPC (verificado en `apps/api/src/http/rpc-server.namespaces.integration.test.ts`) |
| `INTERNAL_SERVER_ERROR` | 500 | Cualquier excepción que no sea un error de dominio: error crudo del driver de Postgres, fallo de un `HTTPError` interno de oRPC, bug | `message: "Internal Server Error"` (el detalle real queda en el log del servidor) | sí, si la causa es transitoria | `apps/api/src/http/error-mapping.ts` (rama final) y `apps/api/src/http/rpc-server.ts` (`INTERNAL_SERVER_ERROR` de oRPC) |

## Errores fuera del envelope

| Respuesta | HTTP | Causa | Qué ve el usuario | ¿Reintentable? | Se levanta en |
|---|---|---|---|---|---|
| `{"error":"Database not configured"}` | 503 | El proceso del API no tiene `DATABASE_URL` ni `TEST_DATABASE_URL`, así que el composition root no monta la base y responde así a todo `/rpc` | texto JSON, **no** el envelope estándar | sí, es un problema de configuración | `apps/api/src/http/composition-root.ts` (rama `else` del `if (databaseUrl)`) |
| `Not Found` (texto plano) | 404 | Ruta `/rpc/...` que no matchea ninguna procedure ni los dos endpoints legacy | texto plano, no es un envelope | no | `apps/api/src/http/router.ts` |
| `Bad Request` (texto plano) | 400 | Body malformado en el webhook de SES | texto plano | no | `apps/api/src/http/webhooks/ses-events.ts:129` |
| `Forbidden` (texto plano) | 403 | Firma inválida o `TopicArn` distinto del esperado en el webhook de SES | texto plano | no | `apps/api/src/http/webhooks/ses-events.ts:133,141` |
| `Service Unavailable` (texto plano) | 503 | El evento de entrega de SES no encontró su fila (todavía no tiene `emse_provider_ref`): el evento se reintenta, no se pierde | texto plano | sí | `apps/api/src/http/webhooks/ses-events.ts:175` |

## Qué cubre el test del mapeo

`apps/api/src/http/error-mapping.test.ts` fija el comportamiento del mapeo:

| Caso | Resultado esperado |
|---|---|
| `TaskNotFound`, `TaskStateNotFound`, `ClientNotFound`, `TimerNotFound` | 404 con el `code` correspondiente |
| `InvalidKanbanOrder`, `InvalidStateTransition`, `TimerAlreadyRunningError` | 409 con su `code` |
| `InvalidClientInput`, `InvalidTimerInput`, `InvalidIncomeInput` | 400 con su `code` y **su mensaje** |
| `Unauthorized` | 401 `UNAUTHORIZED` |
| `HTTPError` de h3 con status 400 | 400 `VALIDATION_ERROR` |
| `Error("boom")` | 500 `INTERNAL_SERVER_ERROR` |
| Error crudo del driver con `code: "22003"` (overflow numérico) | 500 `INTERNAL_SERVER_ERROR` y el mensaje **no** contiene el SQLSTATE, ni el mensaje, ni el nombre de la tabla, ni el de la constraint |
| SQLSTATE de fecha inválida `22008` | 500 `INTERNAL_SERVER_ERROR` sin filtrar el detalle |
| `code` de dominio conocido | status de la tabla y el mensaje del error |
| `code` de dominio **no** registrado | 500 `INTERNAL_SERVER_ERROR` y el mensaje no se filtra |

## El `DomainError` del contrato

`packages/contract/src/shared/errors/index.ts` define un conjunto cerrado de
códigos: `validation`, `unauthenticated`, `forbidden`, `not_found`,
`conflict`, `rate_limited`, `internal`, `unknown`, con el shape
`{ code, message, details? }`. Se exporta desde `@crm/contract`
(`packages/contract/src/shared/index.ts`).

> Inferred: ese esquema quedó atrás de la implementación. El API no lo usa:
> el vocabulario real de `code` es el de `STATUS_BY_CODE`
> (`apps/api/src/http/error-mapping.ts`), en `SCREAMING_SNAKE_CASE`, y el
> `DomainError` del contrato no aparece en ningún archivo de `apps/api` ni de
> `apps/web` en este commit. Los dos vocabularios no se corresponden.

Lo que sí hace el contrato es **declarar por procedure** los errores que
puede devolver, con su status (p. ej. `packages/contract/src/auth/contracts.ts`:
`VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `RATE_LIMITED` 429). oRPC usa esa
declaración: un error `defined: true` cuyo status no coincide con el declarado
vuelve al cliente como `defined: false`.

## Open questions

- **Dueño del documento:** `TBD (owner: TBD)`.
- **¿Se conserva el `DomainError` del contrato?** Hoy no lo consume nadie
  (ver la inferencia de arriba). O se adopta como vocabulario único, o se
  borra del paquete. La decisión cambia el contrato de error que ve el
  cliente.
- **¿Textos de error para la persona usuaria?** Los `message` que hoy ve el
  cliente son los del backend, en inglés, y no hay un mapeo `code → texto`
  por i18n en `apps/web` (`apps/web/i18n/i18n.config.ts` no declara claves de
  error). Falta decidir si el frontend traduce por `code` o si el backend
  expone un mensaje ya localizado.
- **¿Reintentos declarados?** La columna "¿Reintentable?" es lectura
  operativa. Si el producto quiere una política de reintentos (o un header
  `Retry-After` en el 429), hay que declararlo en el código.
