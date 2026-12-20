---
title: Autenticación — estados
owner: TBD
sources:
  - apps/api/src/application/auth/constants.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/verify-otp.ts
  - apps/api/src/application/auth/get-session.ts
  - apps/api/src/application/auth/logout.ts
  - apps/api/src/application/auth/update-profile.ts
  - apps/api/src/application/auth/update-theme.ts
  - apps/api/src/http/auth/auth-routes.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/api/src/http/router.ts
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
verified: 340e51f
status: current
---

# Estados — autenticación y cuenta

Dos entidades tienen ciclo de vida: el **código OTP** (la fila de `login`) y
la **sesión** (la fila de `session`). Los dos diagramas se apoyan en las
constantes de `apps/api/src/application/auth/constants.ts`:

| Constante | Valor | Significado |
|---|---|---|
| `RATE_LIMIT_MAX_ATTEMPTS` | `3` | códigos pedidos por email en la ventana |
| `RATE_LIMIT_WINDOW_MS` | `3_600_000` (1 h) | ventana del límite de tasa |
| `OTP_TTL_MS` | `600_000` (10 min) | vida del código OTP |
| `SESSION_TTL_MS` | `2_592_000_000` (30 d) | vida de la sesión |
| `SESSION_RENEWAL_THRESHOLD_MS` | `1_296_000_000` (15 d) | por debajo de esto la sesión se renueva |

## Código OTP (`login`)

```mermaid
stateDiagram-v2
    [*] --> emitido: RequestOtp.execute
    emitido --> emitido: intento fallido / attempts + 1
    emitido --> verificado: código correcto
    emitido --> expirado: expires_at < now
    emitido --> agotado: attempts >= 5
    verificado --> [*]
    note right of expirado
        Estado derivado:
        no se escribe en la base
    end note
    note right of agotado
        Estado derivado:
        no se escribe en la base
    end note
```

| Desde | Hacia | Disparador | Guarda | Código |
|---|---|---|---|---|
| — | `emitido` | El usuario pide un código (`auth.requestOtp`) | `countRecentByEmail(email, now - RATE_LIMIT_WINDOW_MS) < RATE_LIMIT_MAX_ATTEMPTS`; si no, `RateLimitedError` (HTTP 429) y **no** se inserta la fila | `apps/api/src/application/auth/request-otp.ts:RequestOtp.execute` → `apps/api/src/infrastructure/kysely/login-repository.ts:KyselyLoginRepository.create` |
| `emitido` | `emitido` (contador) | Verificación con un código incorrecto | `comparator.areEqual(login.code, code)` falso **y** `login.attempts < 5` (si ya era `>= 5`, el veredicto es `invalid` y no se incrementa) | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` → `KyselyLoginRepository.incrementAttempts` |
| `emitido` | `verificado` | Verificación con el código correcto | `login.expiresAt >= now`, `login.attempts < 5` y `comparator.areEqual(login.code, code)` verdadero | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` → `KyselyLoginRepository.markConsumed` (escribe `logi_consumed_at`) |
| `emitido` | `expirado` | Se intenta verificar un código vencido | `login.expiresAt < now` → veredicto `expired`. **No hay escritura**: la fila queda como estaba | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` |
| `emitido` | `agotado` | Se intenta verificar un código con los intentos agotados | `login.attempts >= 5` → veredicto `invalid`. **No hay escritura**: la fila queda con `logi_attempts = 5` | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` |

`verificado` es terminal: la fila queda con `logi_consumed_at` y
`KyselyLoginRepository.findLatestByEmail` filtra `logi_consumed_at IS NULL`,
así que un segundo intento con el mismo código no encuentra ninguna fila
viva y el veredicto es `invalid`.

## Sesión (`session`)

```mermaid
stateDiagram-v2
    [*] --> activa: VerifyOtp.execute
    activa --> renovada: lectura con expires_at - now < umbral
    activa --> expirada: expires_at < now
    activa --> cerrada: Logout.execute
    cerrada --> [*]
    expirada --> [*]
    note right of expirada
        Estado derivado:
        no se escribe en la base
    end note
```

| Desde | Hacia | Disparador | Guarda | Código |
|---|---|---|---|---|
| — | `activa` | Verificación correcta del OTP | El mismo `VerifyOtp.execute` inserta la fila con `sess_expires_at = now + SESSION_TTL_MS` y la procedure escribe el `Set-Cookie` | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` → `KyselySessionRepository.create`; `apps/api/src/http/auth/auth-routes.ts:createAuthProcedures` (rama `verifyOtp`) |
| `activa` | `renovada` | Cualquier lectura de la sesión (`auth.session`, o la resolución del `userId` de una request autenticada) | `session.expiresAt - now < SESSION_RENEWAL_THRESHOLD_MS` (15 días) | `apps/api/src/application/auth/get-session.ts:GetSession.execute` → `KyselySessionRepository.updateExpiresAt` |
| `activa` | `expirada` | Se usa una sesión vencida | `session.expiresAt < now` → `GetSession.execute` devuelve `null` y la procedure responde `UNAUTHORIZED` (401). **No hay escritura** | `apps/api/src/application/auth/get-session.ts:GetSession.execute` |
| `activa` | `cerrada` | El usuario cierra sesión (`auth.logout`) | Se lee la cookie `crm_session`; si no hay cookie, no se toca ninguna fila (la procedure responde igual `ok: true` y manda la cookie expirada) | `apps/api/src/application/auth/logout.ts:Logout.execute` → `KyselySessionRepository.softDelete` (escribe `sess_deleted_at`); `apps/api/src/http/auth/cookie.ts:serializeExpiredSessionCookie` |

Leer la sesión no la cambia, salvo por la renovación. `UpdateTheme` y
`UpdateProfile` validan la sesión con la misma guarda
(`session.deletedAt` vacío, `expiresAt` en el futuro y
`tokenHasher.verify`), pero **no** la renuevan
(`apps/api/src/application/auth/update-theme.ts:UpdateTheme.execute`,
`apps/api/src/application/auth/update-profile.ts:UpdateProfile.execute`).

## Hallazgos

1. **`agotado` no es observable desde la API.** El veredicto del contrato es
   `valid | invalid | expired`
   (`packages/contract/src/auth/contracts.ts:verdictSchema`): el caso
   `login.attempts >= 5` devuelve `invalid`, igual que un código incorrecto.
   El frontend muestra el mismo mensaje en los dos casos
   (`apps/web/app/shared/composables/use-auth.ts:VERIFY_ERROR_KEY` mapea
   `invalid` a `auth.otpWrong`), así que la persona no puede distinguir
   "te equivocaste" de "se acabaron los intentos". El diagrama distingue los
   dos estados; la API no.
2. **`expirado` y `agotado` son estados derivados, no filas.** No hay
   ninguna escritura que marque un `login` como vencido o bloqueado. La fila
   sigue en la tabla y `findLatestByEmail` —que sólo filtra
   `logi_consumed_at IS NULL`— la sigue considerando la última del email
   mientras no haya una más nueva. El diagrama los muestra como estados
   porque el veredicto los distingue; la base no.
3. **El presupuesto de intentos se reinicia con cada código nuevo.**
   `logi_attempts` vive en la fila del `login`, y cada pedido de código
   inserta una fila nueva con `attempts = 0`
   (`KyselyLoginRepository.create`). El límite de tasa, en cambio, vive en la
   ventana de una hora y cuenta **todas** las filas del email, consumidas
   incluidas (`KyselyLoginRepository.countRecentByEmail` no filtra
   `logi_consumed_at`). El efecto combinado: se pueden pedir 3 códigos por
   hora y cada uno admite 5 intentos.
4. **La renovación de la base no llega a la cookie en toda request
   autenticada.** `GetSession.execute` renueva `sess_expires_at` siempre que
   se lea la sesión, y la resolución del `userId` pasa por el mismo caso de
   uso (`apps/api/src/http/router.ts:resolveUserIdFromSession`). Pero el
   `Set-Cookie` que renueva el `Max-Age` del navegador sólo lo escribe la
   procedure `auth.session`
   (`apps/api/src/http/auth/auth-routes.ts:createAuthProcedures`, rama
   `session`). En el resto de las requests la sesión vive 30 días más en la
   base y el navegador sigue con la cookie original.
5. **El logout borra por hash sin mirar si la fila ya estaba borrada.**
   `KyselySessionRepository.softDelete` actualiza por `sess_token_hash` sin
   el filtro `sess_deleted_at IS NULL` que sí tienen las consultas
   (`findByTokenHash`). Hoy es inocuo: cada sesión tiene un token UUIDv7
   distinto, así que el hash no se repite.
