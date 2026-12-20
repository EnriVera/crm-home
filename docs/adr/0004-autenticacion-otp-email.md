---
title: 0004 — Autenticación solo por OTP de email
owner: TBD
sources:
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/verify-otp.ts
  - apps/api/src/application/auth/constants.ts
  - apps/api/src/application/auth/errors.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/infrastructure/crypto/otp-generator.ts
  - apps/api/src/infrastructure/crypto/secure-comparator.ts
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - packages/contract/src/auth/contracts.ts
  - docs/PRD-v4.md
  - openspec/specs/api-auth/spec.md
verified: 340e51f
status: current
---

# 0004. Autenticación solo por OTP de email: sin password, sin magic link y sin RBAC

- **Status:** accepted
- **Date:** 2026-09-08 (commits `1bfb3a5`, "feat(auth): wu1 shared contracts, domain ports and rate limits", `01a3a14`, "feat(auth): wu2 request and verify otp use cases", `2c77dd2`, "feat(auth): wu3 session and logout use cases"); la forma funcional estaba ya en `docs/PRD-v4.md` §8.2 (login `/login` + OTP `/login-verification`).
- **Deciders:** owner del producto (PRD-v4 §8.1 y §8.2) y el cambio `backend-auth` (`openspec/specs/api-auth/spec.md`). No hay registro de quién aprueba: TBD (owner: …).
- **Affects:** auth — y, por el aislamiento por `*_user_id`, todas las features que leen datos de usuario: tasks, projects, clients, finance, time, schedules, config.

## Contexto

- El producto es **passwordless por definición**: `docs/PRD-v4.md` §"no-goals y
  alcance" (línea 59) declara "Login/registro passwordless (OTP por email) +
  sesión persistente + cerrar sesión", y §8.2 especifica las dos pantallas
  (`/login` y `/login-verification` con 6 cajas de dígito).
- El **registro es implícito**: "no hay formulario de registro. La primera vez
  que un email valida un OTP correctamente, se crea el usuario y se le siembran
  sus datos por defecto" (`docs/PRD-v4.md`, línea 92).
- El contrato de auth no tiene ningún procedimiento de contraseña:
  `packages/contract/src/auth/contracts.ts:authContract` declara
  `requestOtp`, `verifyOtp`, `logout`, `session`, `updateTheme` y
  `updateProfile`.
- El modelo de datos tampoco: `login` tiene `logi_code`, `logi_expires_at`,
  `logi_attempts` y `logi_consumed_at`, y ninguna columna de hash de contraseña
  (`apps/api/src/infrastructure/kysely/migrations/001_initial.ts:up`).
- La sesión es una cookie httpOnly con token opaco: la tabla `session` guarda
  `sess_token_hash` (SHA-256) y la cookie lleva el token en claro
  (`apps/api/src/http/auth/cookie.ts`, `apps/api/src/application/auth/verify-otp.ts`).
- El modelo es **multi-usuario con aislamiento total**, sin eje de roles:
  `openspec/config.yaml` (`binding_rules`) fija "Multi-user con aislamiento
  total: ninguna query cruza usuarios", y `docs/PRD-v4.md` §13 exige que toda
  tabla de negocio lleve `<prefix>_user_id NOT NULL` + índice.
- El envío del OTP pasa por la cola de emails: `RequestOtp` inserta la fila en
  `login` y encola el email `kind: "otp"` en la **misma transacción**, y el
  disparo del drenaje ocurre **después** del commit.

## Decisión

El **único** mecanismo de acceso es un **código OTP de un solo uso enviado por
email**. No hay contraseñas, no hay magic link y no hay RBAC.

En concreto:

1. **Solicitud** — `RequestOtp.execute`
   (`apps/api/src/application/auth/request-otp.ts`):
   normaliza el email (`trim().toLowerCase()`), aplica un **límite de tasa**
   (corta con `RateLimitedError` si ya hay `RATE_LIMIT_MAX_ATTEMPTS` códigos
   pedidos para ese email en la última hora), genera un código de **6 dígitos**
   con `crypto.randomInt(0, 1_000_000)` y ceros a la izquierda
   (`apps/api/src/infrastructure/crypto/otp-generator.ts:createOtpGenerator`),
   y en **una sola transacción** crea el `login` y encola el email `otp`.
   Devuelve `{ ok: true }` sin esperar al proveedor.
2. **Verificación** — `VerifyOtp.execute`
   (`apps/api/src/application/auth/verify-otp.ts`): devuelve un veredicto
   `valid | invalid | expired`; expira por `OTP_TTL_MS`, corta tras **5
   intentos** (literal en el código, no una constante) y compara el código en
   **tiempo constante** (`apps/api/src/infrastructure/crypto/secure-comparator.ts`).
   Cuando el veredicto es `valid`, la misma transacción marca el login como
   consumido, **crea el usuario si no existe** (registro implícito, con el seed
   de sus datos por defecto) e inserta la sesión con el hash del token.
3. **Constantes** (`apps/api/src/application/auth/constants.ts`):
   `RATE_LIMIT_MAX_ATTEMPTS = 3`, `RATE_LIMIT_WINDOW_MS = 3_600_000` (1 h),
   `OTP_TTL_MS = 600_000` (10 min), `SESSION_TTL_MS = 2_592_000_000` (30 d),
   `SESSION_RENEWAL_THRESHOLD_MS = 1_296_000_000` (15 d).
4. **Cookie de sesión** (`apps/api/src/http/auth/cookie.ts`): se llama
   `crm_session`, es `HttpOnly`, `SameSite=Lax`, `Path=/`,
   `Max-Age=2592000` (30 días) y `Secure` salvo que
   `SESSION_COOKIE_SECURE === "false"`. Se serializa como string (y no con
   `setCookie` de h3) porque el contexto oRPC no expone headers en la
   procedure: el `Set-Cookie` se escribe en `RpcContext.resHeaders` y lo
   adjunta el `ResponseHeadersPlugin`.
5. **Aislamiento sin RBAC**: no existe tabla de roles, ni de permisos, ni
   columna de rol en el modelo, ni guard de autorización. Cada tabla de
   negocio tiene su `<prefix>_user_id` y **todos** los repositorios Kysely
   filtran por el `userId` que sale de la sesión; el `userId` nunca se toma del
   input del cliente.
6. **Sin magic link**: el acceso exige **dos pasos** (pedir el código y
   verificarlo); el enlace no existe como mecanismo de acceso.

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| Contraseña (o usuario + contraseña) | No hay registro de una discusión: el PRD declara el login como passwordless desde el inicio (`docs/PRD-v4.md` línea 59) y ni el contrato ni el esquema tienen un campo de contraseña. **No hay registro de alternativas para esta opción.** |
| Magic link (enlace de acceso por email) | No hay registro de una discusión ni de una implementación: la verificación es siempre por código de 6 dígitos. **No hay registro de alternativas para esta opción.** |
| RBAC (roles, permisos, equipos) | No hay registro de una discusión: el modelo no tiene noción de rol y el aislamiento es por filtrado de columna (`*_user_id`). La pregunta de si el producto necesitará un modelo de permisos (p. ej. estudio compartido) está abierta en `docs/security/auth.md` (Open questions) y **no está resuelta**. |
| Google/OAuth o SSO | No hay registro de una discusión: no existe ningún proveedor de identidad externo en el código (ni dependency, ni endpoint, ni tabla). **No hay registro de alternativas para esta opción.** |
| Tocar el límite de tasa con una tabla aparte | No hay registro: el límite se cuenta con `countRecentByEmail` sobre la propia tabla `login`. |

## Consecuencias

- **Good:**
  - **No hay nada que robar de una tabla de contraseñas**: el único secreto que
    existe es el código OTP de 10 minutos y el token de sesión, que en la base
    está hasheado (`sess_token_hash`).
  - El coste de una credencial filtrada es acotado por el TTL (10 min) y por el
    límite de tasa (3 pedidos por hora y por email).
  - La comparación del código es en tiempo constante y el token de sesión se
    revalida con `timingSafeEqual` (`token-hasher.ts:createTokenHasher.verify`).
  - El registro implícito elimina un formulario y un estado más: el primer OTP
    verificado crea el usuario con sus datos por defecto.
  - La cookie es httpOnly y `SameSite=Lax`: el token no es accesible desde
    JavaScript ni viaja en un POST cross-site.
- **Bad:**
  - **El código OTP se guarda en claro** en `login.logi_code`
    (`001_initial.ts:up`, columna `TEXT`) y **no se borra al consumir el
    login**: `KyselyLoginRepository.markConsumed` solo escribe
    `logi_consumed_at`. La ventana de retención que limpia el código vive en la
    **cola** (`EMAIL_QUEUE_CONTENT_RETENTION_MS`), no en la fila de `login`.
  - **No hay recuperación de cuenta**: el OTP es el único factor y no hay flujo
    de "olvidé mi código" ni un segundo factor.
  - **No hay roles**: cualquier sesión válida ve exactamente los datos de su
    usuario y nada más; compartir estudio entre usuarios no es posible sin
    cambiar el modelo de permisos.
  - El límite de intentos de verificación (`5`) es un **literal en el código**
    (`verify-otp.ts`), no una constante de `constants.ts`: es un número que se
    puede desincronizar del resto de los números de auth.
  - El login depende del canal de email: si el correo no llega, el usuario no
    entra. El drenaje de la cola es la parte frágil del camino (ver ADR 0006).
- **Follow-ups:**
  - Subir el tope de intentos de verificación a `constants.ts`.
  - Definir la política de limpieza de `login.logi_code` tras el consumo.

## Features afectadas

auth (directa). Como toda feature de negocio filtra por `*_user_id`, la
decisión de aislamiento sin RBAC las afecta a todas: tasks, projects, clients,
finance, time, schedules, config. `email` es una dependencia de auth: es el
transporte del OTP.

## Open questions

- ¿Se va a recuperar el acceso sin correo (segundo factor, recuperación de
  cuenta)? Nada de eso está en el código (`owner: TBD`).
- ¿Se va a limpiar `login.logi_code` al consumir el login, y con qué
  retención? Hoy el código queda en claro en la fila (`owner: TBD`).
- ¿Se planean roles, permisos o estudio compartido entre usuarios? Hoy no hay
  ninguna noción de rol en el modelo (`owner: TBD`).
- ¿El `Max-Age` de 30 días de la cookie debería seguir alineado con
  `SESSION_TTL_MS`? No hay registro de una decisión (`owner: TBD`).
- ¿Quién aprueba y cuándo la decisión original? No hay registro
  (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
