---
title: Autenticación y autorización
owner: TBD
sources:
  - apps/api/src/application/auth/**
  - apps/api/src/http/auth/**
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/rpc-context.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/crypto/**
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
  - apps/api/src/infrastructure/kysely/user-repository.ts
  - packages/contract/src/auth/contracts.ts
verified: 340e51f
status: current
---

# Autenticación y autorización

## Cómo se autentica un usuario

El único mecanismo de acceso es un **código OTP de un solo uso enviado por
email**. No hay contraseñas y no hay magic link: no existe ningún campo de
password en el modelo de datos (`apps/api/src/infrastructure/kysely/migrations/001_initial.ts:up` crea
la tabla `login` con `logi_code`, sin columna de hash de contraseña) ni ninguna
procedure de contraseña en el contrato (`packages/contract/src/auth/contracts.ts:authContract`
declara `requestOtp`, `verifyOtp`, `logout`, `session`, `updateTheme` y
`updateProfile`).

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as Navegador (apps/web)
    participant API as API (apps/api)
    participant DB as Postgres
    participant M as SMTP / SES

    U->>W: ingresa su email
    W->>API: auth.requestOtp { email }
    API->>DB: INSERT login (code, expires_at, attempts=0)
    API->>DB: INSERT email_sending (kind=otp, body con el código)
    API-->>W: { ok: true }
    API->>M: worker de drenaje envía el email
    M-->>U: email con el código de 6 dígitos
    U->>W: ingresa el código
    W->>API: auth.verifyOtp { email, code }
    API->>DB: UPDATE login SET consumed_at
    API->>DB: INSERT session (token_hash, expires_at)
    API-->>W: Set-Cookie crm_session + { verdict: valid }
```

### Paso 1 — `auth.requestOtp`

`apps/api/src/application/auth/request-otp.ts:RequestOtp.execute`:

1. Normaliza el email (`trim().toLowerCase()`).
2. Aplica el límite de tasa: cuenta las filas de `login` creadas para ese
   email en la última hora y corta con `RateLimitedError` si ya hay
   `RATE_LIMIT_MAX_ATTEMPTS` (`apps/api/src/application/auth/constants.ts:RATE_LIMIT_MAX_ATTEMPTS`).
3. Genera el código con `apps/api/src/infrastructure/crypto/otp-generator.ts:createOtpGenerator`
   (`crypto.randomInt(0, 1_000_000)`, seis dígitos con ceros a la izquierda).
4. En **una sola transacción** (`transactionManager.run`) inserta la fila en
   `login` y encola el email con `kind: "otp"`
   (`apps/api/src/application/email/enqueue-email.ts:EnqueueEmail.execute` →
   `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.create`).
   La fila de `login` va primero porque `email_sending.emse_login_id` es una
   FK a `login` (`001_initial.ts:up`).
5. Dispara el drenaje **después** del commit
   (`emailDispatchTrigger?.request()`), para que un insert fallido no deje
   nada que enviar.

El render del email lo hace `packages/email/src/otp-email.ts:renderOtpEmail`,
que mete el código en el HTML y en la alternativa de texto plano; la política
del kind `otp` (prioridad 100, 5 intentos, remitente `auth@crmhome.app`) está
en `apps/api/src/infrastructure/email/email-kind-policy.ts:EMAIL_KIND_POLICIES`.

### Paso 2 — `auth.verifyOtp`

`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` devuelve
`verdict: "valid" | "invalid" | "expired"` (el vocabulario está en
`packages/contract/src/auth/contracts.ts:verdictSchema`):

| Veredicto | Condición | Código |
|---|---|---|
| `invalid` | No hay un `login` vivo para ese email | `verify-otp.ts:VerifyOtp.execute` (rama `!login`) |
| `expired` | `login.expiresAt < now` | `verify-otp.ts:VerifyOtp.execute` (rama `login.expiresAt < now`) |
| `invalid` | `login.attempts >= 5` | `verify-otp.ts:VerifyOtp.execute` (rama `login.attempts >= 5`) |
| `invalid` | El código no coincide | `verify-otp.ts:VerifyOtp.execute` (rama `comparator.areEqual`) + `incrementAttempts` |
| `valid` | El código coincide | `verify-otp.ts:VerifyOtp.execute` (rama final) |

La comparación del código es en **tiempo constante**:
`apps/api/src/infrastructure/crypto/secure-comparator.ts:createSecureComparator`
usa `timingSafeEqual` de `node:crypto`.

Cuando el veredicto es `valid`, la misma transacción:

- marca el login como consumido (`logi_consumed_at`,
  `apps/api/src/infrastructure/kysely/login-repository.ts:KyselyLoginRepository.markConsumed`);
- busca el usuario por email y, si no existe, lo crea
  (`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` +
  `apps/api/src/infrastructure/kysely/user-seed-service.ts:KyselyUserSeedService.seed`)
  — el registro es implícito: el primer login verificado crea el usuario;
- inserta la sesión con el **hash** del token
  (`apps/api/src/infrastructure/kysely/session-repository.ts:KyselySessionRepository.create`).

### Constantes

Todas en `apps/api/src/application/auth/constants.ts`:

| Constante | Valor | Significado |
|---|---|---|
| `RATE_LIMIT_MAX_ATTEMPTS` | `3` | códigos pedidos por email en la ventana |
| `RATE_LIMIT_WINDOW_MS` | `3_600_000` (1 h) | ventana del límite de tasa |
| `OTP_TTL_MS` | `600_000` (10 min) | vida del código OTP |
| `SESSION_TTL_MS` | `2_592_000_000` (30 d) | vida de la sesión |
| `SESSION_RENEWAL_THRESHOLD_MS` | `1_296_000_000` (15 d) | por debajo de esto, la sesión se renueva |

> Nota: el tope de **intentos de verificación** es el literal `5` escrito en
> `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`
> (`login.attempts >= 5`), no una constante de `constants.ts`. El contador
> `logi_attempts` lo sube `KyselyLoginRepository.incrementAttempts`.

### Token de sesión

- El token se genera con `apps/api/src/infrastructure/crypto/id-generator.ts:createIdGenerator`
  (un **UUIDv7**, `uuidv7()`) y **nunca se guarda en claro**: en la tabla
  `session` se guarda `sess_token_hash`, el SHA-256 hexadecimal del token
  (`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher.hash`).
- La fila de `session` tiene `sess_expires_at` y `sess_deleted_at`
  (`001_initial.ts:up`); hay un índice único parcial sobre
  `sess_token_hash` donde `sess_deleted_at IS NULL`.
- La cookie `crm_session` **no viaja en el cuerpo de la respuesta**: la
  procedure escribe el `Set-Cookie` en el contexto oRPC
  (`apps/api/src/http/auth/auth-routes.ts:createAuthProcedures`, rama `verifyOtp`)
  y devuelve solo `{ verdict }`.

## La cookie de sesión

`apps/api/src/http/auth/cookie.ts`:

| Atributo | Valor | Dónde |
|---|---|---|
| Nombre | `crm_session` | `cookie.ts:SESSION_COOKIE_NAME` |
| Valor | el token de sesión, con `encodeURIComponent` | `cookie.ts:serializeSessionCookie` |
| `HttpOnly` | siempre | `cookie.ts:sessionCookieAttributes` |
| `SameSite` | `Lax` | `cookie.ts:sessionCookieAttributes` |
| `Secure` | presente salvo que `SESSION_COOKIE_SECURE === "false"` | `cookie.ts:isSecureCookie` |
| `Path` | `/` | `cookie.ts:sessionCookieAttributes` |
| `Max-Age` | `2592000` (30 días) | `cookie.ts:SESSION_COOKIE_MAX_AGE_SECONDS` |

El logout responde la cookie expirada equivalente (`Max-Age=0`) con los mismos
atributos (`cookie.ts:serializeExpiredSessionCookie`).

El frontend manda las cookies con `credentials: "include"`
(`apps/web/app/shared/vendor/orpc/client.ts:668-671`); el token no se guarda en
`localStorage` ni en `sessionStorage` (esos almacenes solo guardan preferencias
de UI: tema, paletas, filtros de vista).

## Cómo se hace cumplir la sesión

### Por procedure: `requireUserId(context)`

`apps/api/src/http/request-user.ts:requireUserId` llama a
`context.resolveUserId()` y, si no hay identidad, lanza
`Unauthorized("Authentication required")`
(`apps/api/src/domain/errors.ts:Unauthorized`). El status sale de la tabla de
`apps/api/src/http/error-mapping.ts:STATUS_BY_CODE` (`UNAUTHORIZED: 401`).

Cada procedure autenticada llama a `requireUserId` antes de tocar el dominio.
Ejemplos: `apps/api/src/http/clients/clients-routes.ts:createClientProcedures`
(las seis procedures), `apps/api/src/http/tasks/tasks-routes.ts`,
`apps/api/src/http/incomes/incomes-routes.ts`,
`apps/api/src/http/expenses/expenses-routes.ts`,
`apps/api/src/http/transfers/transfers-routes.ts`,
`apps/api/src/http/schedules/schedules-routes.ts`.

### Identidad: de la cookie al `userId`

1. `apps/api/src/http/router.ts:createRpcHandler` crea el contexto de la
   request con `createRpcContext(event, () => resolveUserIdFromSession(event, deps.getSession))`.
2. `apps/api/src/http/rpc-context.ts:createRpcContext` arma el contexto con
   headers, cookies parseadas y un `resHeaders` (donde se escribe el
   `Set-Cookie`). `resolveUserId()` es **lazy y memoizado**: una request no
   paga el lookup si no hace falta.
3. `apps/api/src/http/router.ts:resolveUserIdFromSession` extrae el token de
   la cookie `crm_session` con una expresión regular y lo valida con el caso
   de uso `GetSession` (`apps/api/src/application/auth/get-session.ts:GetSession.execute`),
   que busca la sesión por hash, exige `deletedAt` vacío y `expiresAt` en el
   futuro, y revalida el token con `timingSafeEqual`
   (`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher.verify`).
   Devuelve `user.id` o `null`.

### Endpoints legacy: guardas 401 explícitas

Dos endpoints no son procedures oRPC y se sirven a mano
(`apps/api/src/http/router.ts:createRpcHandler`): `tasks/types-for-form` y
`tasks/categories-by-type`. Reciben el input por query string y devuelven un
array plano, así que quedaron fuera del servidor oRPC.

El router les inyecta el `userId` como header `X-User-Id`
(`router.ts:withRequestHeader`) y **exige sesión**: sin cookie válida
responde `401` con `{ defined: true, code: "UNAUTHORIZED", message: "Authentication required" }`.
El handler legacy también tiene su propio guardia
(`apps/api/src/http/request-user.ts:readUserId`, que tira `Unauthorized` si
falta el header `X-User-Id`).

> El comentario del router explica el motivo del cambio: antes, el `X-User-Id`
> lo mandaba el cliente, y sin sesión un llamador podía leer las categorías de
> otro usuario.

## Roles × permisos

**No existe RBAC.** No hay tabla de roles, ni de permisos, ni columnas de rol
en el modelo de datos, ni un guard de autorización: la búsqueda de `role`,
`roles`, `permission`, `permissions`, `rbac` y `scope` en `apps/` y
`packages/` sólo encuentra atributos ARIA/HTML (`role="group"`,
`role="tablist"`, etc.) en los componentes de `apps/web/app/ui/`.

El aislamiento entre usuarios es **por filtrado de columna en los
repositorios Kysely**: cada tabla de dominio tiene una columna `*_user_id` y
**todas** las consultas filtran por el `userId` que viene de la sesión.

Ejemplo citado — `apps/api/src/infrastructure/kysely/client-repository.ts:KyselyClientRepository.list`:

```ts
const base = this.db
  .selectFrom("client")
  .selectAll()
  .where("clie_user_id", "=", params.userId)
  .where("clie_deleted_at", "is", null);
```

El mismo patrón aparece en `findById`, `update` y `softDelete` de ese
repositorio, y en el resto de los repositorios multi-tenant:

| Tabla | Columna de dueño | Repositorio |
|---|---|---|
| `client` | `clie_user_id` | `apps/api/src/infrastructure/kysely/client-repository.ts` |
| `income` | `inco_user_id` | `apps/api/src/infrastructure/kysely/income-repository.ts` |
| `expense` | `expe_user_id` | `apps/api/src/infrastructure/kysely/expense-repository.ts` |
| `transfer` | `tran_user_id` | `apps/api/src/infrastructure/kysely/transfer-repository.ts` |
| `accounts` | `acco_user_id` | `apps/api/src/infrastructure/kysely/account-repository.ts` |
| `categories` | `cate_user_id` | `apps/api/src/infrastructure/kysely/category-repository.ts` |
| `task_state` | `tast_user_id` | `apps/api/src/infrastructure/kysely/task-state-repository.ts` |
| `types` | `type_user_id` | `apps/api/src/infrastructure/kysely/type-repository.ts` |
| `schedule` | `sche_user_id` | `apps/api/src/infrastructure/kysely/schedule-repository.ts` |
| `project` | `proj_user_id` | `apps/api/src/infrastructure/kysely/project-repository.ts` |

El `userId` que llega al repositorio sale siempre de `requireUserId(context)`,
o sea de la cookie de sesión: **nunca** del input del cliente. El comentario de
`client-repository.ts:KyselyClientRepository` lo dice explícitamente
("Nunca aceptar un `userId` del input del cliente").

Consecuencia: **toda sesión válida ve exactamente los datos de su propio
usuario y nada más**. No hay un segundo eje de autorización (roles, equipos,
estudios compartidos): un usuario que quisiera ver datos de otro usuario
necesitaría que el repositorio no filtrara, y el repositorio filtra.

## CORS

`apps/api/src/http/composition-root.ts:createCompositionRoot` monta el handler
de CORS con una **allowlist** de orígenes: `env.WEB_ORIGINS` dividido por
comas, con `http://localhost:5175` como valor por defecto. Se permite
`credentials: true` y los métodos `GET, POST, PUT, DELETE, PATCH, OPTIONS`,
con `allowedHeaders: ["Content-Type", "Authorization"]`. El origin nunca es
`*` porque el cliente manda credenciales.

## Secretos

- La sesión no usa un secreto de servidor: es un token opaco que se busca por
  su SHA-256 en `session`. El atacante con la base no puede reutilizar el
  token de una cookie (sólo su hash).
- Las credenciales de SMTP vienen del entorno (`SMTP_URL` o
  `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_SECURE`); la URL se
  parsea en `apps/api/src/infrastructure/email/parse-smtp-url.ts:parseSmtpUrl`
  y la contraseña nunca se loguea
  (`parse-smtp-url.ts:redactUrlUserinfo`,
  `apps/api/src/http/composition-root.ts:describeSmtpTarget`).
- Las credenciales de AWS (SES) salen del SDK por la cadena estándar de
  credenciales; el código sólo lee `AWS_REGION`, `SES_FROM_EMAIL` y
  `SES_CONFIGURATION_SET` (`apps/api/src/http/composition-root.ts:AppEnv`).
- La rotación de secretos no está definida en el código: ver Open questions.

## Open questions

- **¿Se planean roles o permisos** (RBAC, equipos, compartir estudio entre
  usuarios)? Hoy el aislamiento es puramente por `*_user_id` y no hay
  ninguna noción de rol en el modelo. Si el producto necesita que un estudio
  compartido vea los datos de otro usuario, hay que decidir el modelo de
  permisos antes: `owner: TBD`.
- ¿Se quiere un segundo factor o recuperación de cuenta (el código OTP es hoy
  el único factor y no hay flujo de "olvidé mi código")? `owner: TBD`.
- ¿Cuál es el proceso de rotación de las credenciales de SMTP y de AWS, y con
  qué periodicidad se revisan las sesiones activas (cuántas hay, cuántas
  están vencidas)? Nada de eso está en el código. `owner: TBD`.
- ¿El `Max-Age` de 30 días de la cookie debería seguir alineado con
  `SESSION_TTL_MS`, o conviene acortar la vida de la cookie aunque la sesión
  siga viva en la base? `owner: TBD`.
- ¿El tope de intentos de verificación (literal `5` en `verify-otp.ts`) debería
  pasar a `constants.ts` junto al resto de los números de auth? `owner: TBD`.
