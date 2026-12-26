---
title: Autenticación y cuenta de usuario
owner: TBD
sources:
  - apps/api/src/application/auth/**
  - apps/api/src/http/auth/**
  - apps/api/src/http/rpc-context.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/domain/ports/login-repository.ts
  - apps/api/src/domain/ports/session-repository.ts
  - apps/api/src/domain/ports/user-repository.ts
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
  - apps/api/src/infrastructure/kysely/user-repository.ts
  - apps/web/app/ui/views/login.vue
  - apps/web/app/ui/views/login-verification.vue
  - apps/web/app/shared/composables/use-auth.ts
  - apps/web/app/infrastructure/auth/orpc-auth.ts
  - packages/contract/src/auth/**
verified: 340e51f
status: current
---

# Autenticación y cuenta de usuario

## Qué hace

Resuelve **cómo entra una persona a la aplicación y cómo se identifica su
cuenta**, en tres piezas:

1. **Acceso**: un código OTP de seis dígitos que llega por email. No hay
   contraseñas ni magic link: el contrato declara exactamente seis procedures
   —`requestOtp`, `verifyOtp`, `logout`, `session`, `updateTheme`,
   `updateProfile`— y ninguna de password
   (`packages/contract/src/auth/contracts.ts:authContract`).
2. **Sesión**: el token viaja en una cookie httpOnly (`crm_session`) y la
   base guarda **sólo su hash** SHA-256
   (`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`,
   `apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher`).
   Cada request autenticada resuelve su `userId` desde esa cookie
   (`apps/api/src/http/request-user.ts:requireUserId`).
3. **Cuenta**: el primer login verificado **crea** el usuario si no existe
   (`apps/api/src/infrastructure/kysely/user-seed-service.ts:KyselyUserSeedService.seed`).
   De la cuenta se edita el nombre y el estudio
   (`apps/api/src/application/auth/update-profile.ts:UpdateProfile.execute`) y
   el tema (`apps/api/src/application/auth/update-theme.ts:UpdateTheme.execute`).

> Inferred: el alta del usuario es implícita a propósito — el producto no pide
> un formulario de registro; el email verificado *es* el alta. Lo que el código
> dice con certeza es que `seed` inserta el usuario, sus estados de tarea, su
> cuenta en efectivo, sus tipos y sus categorías la primera vez que un OTP
> verificado llega a un email que no tenía cuenta
> (`user-seed-service.ts:KyselyUserSeedService.seed`).

### Casos de uso (una línea cada uno)

| Caso de uso | Procedure | Código |
|---|---|---|
| Pedir un código de acceso | `auth.requestOtp` | `apps/api/src/application/auth/request-otp.ts:RequestOtp.execute` |
| Verificar el código y abrir sesión | `auth.verifyOtp` | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` |
| Leer la sesión actual | `auth.session` | `apps/api/src/application/auth/get-session.ts:GetSession.execute` |
| Cerrar la sesión | `auth.logout` | `apps/api/src/application/auth/logout.ts:Logout.execute` |
| Guardar la preferencia de tema | `auth.updateTheme` | `apps/api/src/application/auth/update-theme.ts:UpdateTheme.execute` |
| Editar nombre y estudio | `auth.updateProfile` | `apps/api/src/application/auth/update-profile.ts:UpdateProfile.execute` |

## Quién la usa

- **La persona que entra por el navegador**: recorre
  `apps/web/app/ui/views/login.vue` (pide el email) y
  `apps/web/app/ui/views/login-verification.vue` (carga el código). Las dos
  vistas hablan con `apps/web/app/shared/composables/use-auth.ts:useAuth`, que
  es la única puerta de la UI hacia la autenticación, y ésta con
  `apps/web/app/infrastructure/auth/orpc-auth.ts`, el único módulo que habla
  con el backend por auth.
- **El resto de los bounded contexts** (`accounts`, `categories`, `clients`,
  `config`, `expenses`, `incomes`, `project`, `schedules`, `tasks`, `time`,
  `transfers`, `types`): todas sus procedures empiezan por
  `requireUserId(context)` — los doce archivos de routes de esos contextos lo
  importan (`grep -rl requireUserId apps/api/src/http/`), así que el aislamiento
  entre usuarios se apoya en esta sesión. La política completa está en
  [Autenticación y autorización](../../security/auth.md).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    subgraph web["apps/web — Nuxt 4 SPA"]
        loginView["LoginView<br/>login.vue"]
        verifyView["LoginVerificationView<br/>login-verification.vue"]
        composable["useAuth<br/>shared/composables/use-auth.ts"]
        adapter["orpc-auth<br/>infrastructure/auth/orpc-auth.ts"]
    end
    subgraph api["apps/api — Nitro 3, servidor oRPC"]
        procedures["createAuthProcedures<br/>http/auth/auth-routes.ts"]
        reqOtp["RequestOtp"]
        verOtp["VerifyOtp"]
        getSess["GetSession"]
        logout["Logout"]
        profile["UpdateProfile / UpdateTheme"]
        enqueue["EnqueueEmail<br/>application/email/enqueue-email.ts"]
        drain["EmailDrainWorker<br/>infrastructure/email"]
        repos["Repositorios Kysely<br/>login / session / user"]
    end
    subgraph infra["Infraestructura"]
        pg[("Postgres")]
        mail["SMTP o SES"]
        tmpl["@crm/email<br/>renderOtpEmail"]
    end
    loginView --> composable
    verifyView --> composable
    composable --> adapter
    adapter -->|"POST /rpc/auth/*"| procedures
    procedures --> reqOtp
    procedures --> verOtp
    procedures --> getSess
    procedures --> logout
    procedures --> profile
    reqOtp --> repos
    verOtp --> repos
    getSess --> repos
    reqOtp --> enqueue
    enqueue --> tmpl
    enqueue --> repos
    enqueue -->|"dispara el drenaje"| drain
    drain --> repos
    drain --> mail
    repos --> pg
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `LoginView` | Pide el email, valida el formato y navega a la verificación | `apps/web/app/ui/views/login.vue` |
| `LoginVerificationView` | Carga el código de 6 dígitos, reenvía el email y vuelve al destino original | `apps/web/app/ui/views/login-verification.vue` |
| `useAuth` | Única puerta de la UI: traduce los fallos a claves de i18n y mantiene el estado de carga | `apps/web/app/shared/composables/use-auth.ts:useAuth` |
| `orpc-auth` | Traductor de fallos de transporte a un conjunto cerrado de códigos (`validation`, `unauthenticated`, `rate_limited`, `unknown`) | `apps/web/app/infrastructure/auth/orpc-auth.ts` |
| `createAuthProcedures` | Las seis procedures oRPC; escriben el `Set-Cookie` en `context.resHeaders` | `apps/api/src/http/auth/auth-routes.ts:createAuthProcedures` |
| `RequestOtp` | Límite de tasa, generación del código y encolado del email en una sola transacción | `apps/api/src/application/auth/request-otp.ts:RequestOtp.execute` |
| `VerifyOtp` | Compara el código en tiempo constante, consume el login, crea usuario y sesión | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` |
| `GetSession` | Valida la sesión, renueva si está por expirar y devuelve el usuario | `apps/api/src/application/auth/get-session.ts:GetSession.execute` |
| `Logout` | Borra lógicamente la sesión por hash del token | `apps/api/src/application/auth/logout.ts:Logout.execute` |
| `UpdateProfile` / `UpdateTheme` | Editan los campos de perfil y la preferencia de tema | `apps/api/src/application/auth/update-profile.ts`, `apps/api/src/application/auth/update-theme.ts` |
| `EnqueueEmail` | Renderiza la plantilla del kind `otp` y escribe la fila en `email_sending` | `apps/api/src/application/email/enqueue-email.ts:EnqueueEmail.execute` |
| `EmailDrainWorker` + `drainEmailSending` | Reclaman filas con lease, envían y reprograman los reintentos | `apps/api/src/http/composition-root.ts:EmailDrainWorker`, `apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending` |
| Repositorios Kysely | Acceso a `login`, `session` y `user` | `apps/api/src/infrastructure/kysely/login-repository.ts`, `session-repository.ts`, `user-repository.ts` |

## Dependencias de la feature

### Externas

| Dependencia | Para qué | Dónde |
|---|---|---|
| **Postgres** | Tablas `user`, `login` y `session`, más `email_sending` (la cola que usa el flujo del OTP) | `apps/api/src/infrastructure/kysely/database.ts:DatabaseSchema`; en dev, `docker-compose.yml` (`postgres:17-alpine`) |
| **SMTP o SES** | Transporte del email con el código | `apps/api/src/infrastructure/email/create-email-sender.ts:createEmailSender` — la presencia de `SES_FROM_EMAIL` elige SES, la de `SMTP_URL` elige SMTP (Mailpit en desarrollo) y sin ninguna, un sender de consola |
| **`@crm/email`** | Plantilla y texto plano del email OTP (paquete del monorepo, `packages/email`) | `packages/email/src/otp-email.ts:renderOtpEmail`, invocado por `apps/api/src/infrastructure/email/octane-email-template-renderer.ts` |

### Internas

- `packages/contract/src/auth/contracts.ts:authContract` — el contrato zod que
  comparten API y frontend (el único lugar donde vive el vocabulario
  `valid | invalid | expired`).
- `apps/api/src/http/rpc-context.ts:createRpcContext` — cookies, headers de
  request y `resHeaders` (donde se escribe el `Set-Cookie`).
- `apps/api/src/http/request-user.ts:requireUserId` — la guarda que toda
  procedure autenticada usa para obtener el `userId`.

## Usa / usado por

- **Usa**: Postgres, SMTP/SES, `@crm/email`, el contrato de auth y el
  contexto oRPC.
- **Usada por**: las procedures de todos los demás bounded contexts, a través
  de `requireUserId(context)`, y por el middleware global del frontend
  (`apps/web/app/middleware/auth.global.ts`), que decide si una ruta exige
  sesión (`meta.auth`) o la prohíbe (`meta.guest`).

## Ver también

- [Modelo de datos](data.md) — `user`, `login`, `session` y el diccionario de
  campos.
- [Estados](states.md) — el ciclo de vida del código OTP y de la sesión.
- [Flujos](flows.md) — el login completo y una request autenticada.
- [Autenticación y autorización](../../security/auth.md) — **la política de
  seguridad vive ahí**: cookie, CORS, secretos, aislamiento por `*_user_id` y
  RBAC (que no existe). Acá sólo se describe el funcionamiento.
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) — dónde vive
  cada pieza.
- [Errores](../../operations/errors.md) — la tabla de códigos de error y sus
  status HTTP.
- [Runbook: cola de emails trabada](../../operations/runbooks/cola-de-emails-trabada.md)
  — qué hacer cuando el email del código no sale.

## Open questions

- ¿El límite de tasa del OTP debería contar también los códigos **consumidos**
  (`login.logi_consumed_at IS NOT NULL`)? Hoy `countRecentByEmail` cuenta
  todas las filas de la ventana, así que tres logins correctos en una hora
  bloquean el cuarto pedido para ese email. `owner: TBD`.
- ¿El tope de intentos de verificación (literal `5` en
  `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`) debería
  pasar a `apps/api/src/application/auth/constants.ts` junto al resto de los
  números de auth? `owner: TBD`.
- El registro del usuario escribe `user_accepted_terms_at` y
  `user_terms_version = "1.0"` sin que exista un flujo de aceptación de
  términos en el código
  (`apps/api/src/infrastructure/kysely/user-seed-service.ts:KyselyUserSeedService.seed`).
  ¿Es correcto? `owner: TBD`.
