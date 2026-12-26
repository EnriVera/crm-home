---
title: Autenticación — flujos
owner: TBD
sources:
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/verify-otp.ts
  - apps/api/src/application/auth/get-session.ts
  - apps/api/src/application/auth/logout.ts
  - apps/api/src/application/auth/constants.ts
  - apps/api/src/application/email/enqueue-email.ts
  - apps/api/src/http/auth/auth-routes.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/api/src/http/rpc-context.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/email/drain-email-sending.ts
  - apps/api/src/infrastructure/email/email-kind-policy.ts
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
  - apps/api/src/infrastructure/kysely/email-sending-repository.ts
  - packages/contract/src/auth/contracts.ts
  - packages/email/src/otp-email.ts
  - apps/web/app/shared/composables/use-auth.ts
  - apps/web/app/infrastructure/auth/orpc-auth.ts
verified: 340e51f
status: current
---

# Flujos — autenticación y cuenta

## Login completo: pedir el código, recibirlo, verificarlo

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant V as Vistas web
    participant C as orpc-auth
    participant P as createAuthProcedures
    participant RO as RequestOtp
    participant EQ as EnqueueEmail
    participant VO as VerifyOtp
    participant DB as Postgres
    participant DW as EmailDrainWorker
    participant M as SMTP o SES
    U->>V: email
    V->>C: requestOtp(email)
    C->>P: POST /rpc/auth/requestOtp
    P->>RO: execute({ email })
    RO->>DB: countRecentByEmail(email, now - 1 h)
    alt 3 o más códigos pedidos en la ventana
        RO-->>P: RateLimitedError
        P-->>C: 429 RATE_LIMITED
        C-->>V: error rate_limited
    else dentro del límite
        RO->>DB: INSERT login (code, expires_at, attempts=0)
        RO->>EQ: enqueueEmail(kind=otp, to, loginId)
        EQ->>DB: INSERT email_sending (pending, priority=100)
        RO->>DW: request() después del commit
        RO-->>P: { ok: true }
        P-->>C: 200 { ok: true }
    end
    DW->>DB: claimBatch() cambia la fila a processing con lease
    DW->>M: send(asunto, html, texto plano)
    alt envío aceptado
        DW->>DB: markSentBatch cambia la fila a sent
        M-->>U: email con el código de 6 dígitos
    else error retryable
        DW->>DB: scheduleRetryBatch deja la fila en pending con backoff
    else error no retryable o intentos agotados
        DW->>DB: markFailedBatch cambia la fila a failed
    end
    U->>V: código de 6 dígitos
    V->>C: verifyOtp(email, code)
    C->>P: POST /rpc/auth/verifyOtp
    P->>VO: execute({ email, code })
    VO->>DB: findLatestByEmail (logi_consumed_at IS NULL)
    alt no hay un login vivo para ese email
        VO-->>P: verdict invalid
    else el login está vencido
        VO-->>P: verdict expired
    else los intentos están agotados
        VO-->>P: verdict invalid
    else el código no coincide
        VO->>DB: incrementAttempts
        VO-->>P: verdict invalid
    else el código coincide
        VO->>DB: markConsumed + INSERT session (+ INSERT user si no existía)
        VO-->>P: verdict valid y sessionToken
        P-->>C: 200 { verdict: valid } con Set-Cookie crm_session
    end
    C-->>V: verdict
```

### Detalle de cada paso

El tramo del drenaje (de `claimBatch()` en adelante) sólo ocurre cuando el
pedido no fue bloqueado por el límite de tasa: sin fila en
`email_sending` no hay nada que reclamar.

1. **Normalización y límite de tasa.** `RequestOtp.execute` normaliza el
   email con `trim().toLowerCase()` y cuenta las filas de `login` creadas para
   ese email en la última hora
   (`apps/api/src/application/auth/request-otp.ts:RequestOtp.execute` →
   `KyselyLoginRepository.countRecentByEmail`). Con 3 o más, lanza
   `RateLimitedError` (`apps/api/src/application/auth/errors.ts:RateLimitedError`),
   que el mapeo de errores traduce a **429 `RATE_LIMITED`**
   (`apps/api/src/http/error-mapping.ts:STATUS_BY_CODE`).
2. **Una sola transacción.** El `login` y el `email_sending` se escriben en la
   misma transacción (`KyselyTransactionManager.run`): o quedan los dos, o no
   queda ninguno. El `login` va primero porque `email_sending.emse_login_id`
   es una FK a `login(logi_id)` (`001_initial.ts:up`).
3. **Encolado.** `EnqueueEmail.execute` renderiza la plantilla del kind `otp`
   (`packages/email/src/otp-email.ts:renderOtpEmail`, vía
   `apps/api/src/infrastructure/email/octane-email-template-renderer.ts`) y
   escribe la fila con la política del kind: prioridad `100`, 5 intentos y
   remitente `auth@crmhome.app`
   (`apps/api/src/infrastructure/email/email-kind-policy.ts:EMAIL_KIND_POLICIES`).
4. **Disparo del drenaje.** `emailDispatchTrigger.request()` se llama
   **después** del commit (`RequestOtp.execute`), para que un insert fallido
   no deje nada que enviar. `EmailDrainWorker.request()` no bloquea al
   llamador: marca que hay trabajo y el draining corre aparte
   (`apps/api/src/http/composition-root.ts:EmailDrainWorker`).
5. **Drenaje.** `drainEmailSending` libera los leases vencidos, reclama un
   lote con `FOR UPDATE SKIP LOCKED` (ordenado por `emse_priority` y
   `emse_created_at`), envía con concurrencia acotada y cierra cada fila por
   separado (`apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending`).
   Un error retryable reprograma la fila con backoff exponencial
   (base 30 s, tope 15 min); cuando se agotan los intentos de la fila
   (`emse_max_attempts`, que el `create` copia de la política) la fila pasa
   a `failed`.
6. **Verificación.** `VerifyOtp.execute` busca el último `login` sin
   consumir, compara el código en tiempo constante
   (`apps/api/src/infrastructure/crypto/secure-comparator.ts:createSecureComparator`)
   y, si coincide, consume el `login`, crea la sesión con el **hash** del
   token (`sha256`, `apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher`)
   y crea la cuenta si el email todavía no tenía usuario
   (`apps/api/src/infrastructure/kysely/user-seed-service.ts:KyselyUserSeedService.seed`).
   Todo eso en una transacción.
7. **Cookie.** La procedure no devuelve el token en el cuerpo: escribe el
   `Set-Cookie` en `context.resHeaders` y responde sólo `{ verdict }`
   (`apps/api/src/http/auth/auth-routes.ts:createAuthProcedures`,
   `apps/api/src/http/auth/cookie.ts:serializeSessionCookie`).

### Caminos de falla

| Falla | Dónde se decide | Qué ve la persona | Qué queda en la base |
|---|---|---|---|
| **Email con formato inválido** | El contrato, antes del caso de uso: `emailSchema` (`packages/contract/src/auth/contracts.ts:emailSchema`) | `auth.errors.invalidEmail` (el propio navegador ya lo avisa: `apps/web/app/ui/views/login.vue` valida con un patrón antes de llamar) | Nada |
| **Límite de tasa** | `RequestOtp.execute` | `auth.errors.rateLimited` | Nada: el corte es anterior al insert |
| **Código incorrecto** | `VerifyOtp.execute` (`comparator.areEqual` falso) | `auth.otpWrong`; la vista limpia el campo para que se escriba de nuevo | `logi_attempts + 1` |
| **Código expirado** | `VerifyOtp.execute` (`login.expiresAt < now`) | `auth.otpExpired` | La fila queda sin tocar: no se marca expirada |
| **Intentos agotados** | `VerifyOtp.execute` (`login.attempts >= 5`) | `auth.otpWrong` — el mismo mensaje que un código incorrecto (los dos veredictos son `invalid`) | La fila queda con `logi_attempts = 5`; el contador no sube más |
| **El email no sale de la cola** | El drainer, no el caso de uso: la fila queda `pending` con un próximo intento, o `failed` si se agotaron los intentos | La persona no recibe el código; si escribe algo, la verificación devuelve `invalid` y el contador sube | La fila de `login` existe y vive hasta `logi_expires_at` (10 min); la de `email_sending` queda `pending` (con `emse_next_attempt_at`) o `failed` |
| **SMTP mal configurado** | `apps/api/src/http/composition-root.ts:createCompositionRoot` captura el error al construir el sender y **no tumba el arranque**: la cola sigue esperando | La persona pide el código y no llega | La fila `email_sending` queda `pending`; el runbook [cola de emails trabada](../../operations/runbooks/cola-de-emails-trabada.md) dice qué mirar |
| **Falla el encolado** | La transacción de `RequestOtp.execute` se revierte (Kysely) y el error sube | Error de servidor (500 `INTERNAL_SERVER_ERROR`, `apps/api/src/http/error-mapping.ts:mapDomainErrorToStatus`) | Nada: ni `login` ni `email_sending` |

> Nota: `docs/operations/errors.md` tiene la tabla completa de códigos de
> error y sus status; `docs/security/auth.md` tiene la política (cookie,
> CORS, secretos, aislamiento por usuario).

## Request autenticada: de la cookie al `userId`

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant B as Navegador (fetch con credentials)
    participant R as createRpcHandler
    participant CTX as createRpcContext
    participant GS as GetSession
    participant DB as Postgres
    participant PR as Procedure autenticada
    participant RU as requireUserId
    U->>B: pide /rpc/tasks/list
    B->>R: POST con la cookie crm_session
    R->>CTX: createRpcContext(event, resolveUserIdFromSession)
    CTX-->>R: cookies, reqHeaders y resHeaders
    R->>PR: procedure(input, context)
    PR->>RU: requireUserId(context)
    RU->>CTX: resolveUserId()
    CTX->>R: resolveUserIdFromSession(event, getSession)
    R->>GS: execute({ token })
    GS->>DB: findByTokenHash(sha256(token))
    alt sin cookie, sesión borrada, vencida o token inválido
        GS-->>R: null
        R-->>CTX: null
        CTX-->>RU: null
        RU-->>PR: Unauthorized
        PR-->>B: 401 UNAUTHORIZED
    else sesión válida
        GS->>DB: updateExpiresAt si falta menos de 15 días
        GS-->>R: user
        R-->>CTX: user.id
        CTX-->>RU: user.id
        RU-->>PR: userId
        PR->>DB: consulta filtrada por *_user_id
        PR-->>B: 200
    end
```

1. **El contexto.** `createRpcContext` arma el contexto de la request con los
   headers, las cookies parseadas y un `resHeaders` vacío donde se escriben
   los `Set-Cookie` (`apps/api/src/http/rpc-context.ts:createRpcContext`).
   `resolveUserId()` es **lazy y memoizado**: una request que no lo pide no
   paga el lookup.
2. **La resolución.** `resolveUserIdFromSession` saca el token de la cookie
   `crm_session` con una expresión regular y lo valida con `GetSession`
   (`apps/api/src/http/router.ts:resolveUserIdFromSession`). `GetSession`
   busca por hash, exige `deletedAt` vacío y `expiresAt` en el futuro, y
   revalida el token con `timingSafeEqual`
   (`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher.verify`).
3. **La guarda.** `requireUserId` lanza `Unauthorized` si no hay `userId`
   (`apps/api/src/http/request-user.ts:requireUserId`), que el mapeo traduce
   a **401 `UNAUTHORIZED`** (`apps/api/src/http/error-mapping.ts:STATUS_BY_CODE`).
4. **El aislamiento.** El `userId` que llega al repositorio sale siempre de
   la sesión, nunca del input del cliente; los repositorios filtran por la
   columna `*_user_id`. La lista completa de tablas está en
   [Autenticación y autorización](../../security/auth.md).

### Caminos de falla

| Falla | Resultado |
|---|---|
| Sin cookie `crm_session` | 401 `UNAUTHORIZED` |
| Cookie con un token que no está en `session` | 401 `UNAUTHORIZED` (`findByTokenHash` no encuentra la fila) |
| Cookie de una sesión cerrada con logout (`sess_deleted_at` puesto) | 401 `UNAUTHORIZED` |
| Cookie de una sesión vencida (`sess_expires_at` en el pasado) | 401 `UNAUTHORIZED` |
| Cookie con un token cuyo hash no cuadra con la fila | 401 `UNAUTHORIZED` (`tokenHasher.verify`) |
| Dos endpoints legacy (`tasks/types-for-form`, `tasks/categories-by-type`) sin cookie válida | 401 con `{ defined: true, code: "UNAUTHORIZED", message: "Authentication required" }` (`apps/api/src/http/router.ts:createRpcHandler`) |

### Reintentos, idempotencia y tiempos

- **Idempotencia**: `auth.requestOtp` **no** es idempotente — cada llamada
  inserta una fila de `login` y encola un email. `auth.logout` sí lo es: el
  `softDelete` por hash no falla si la sesión ya estaba cerrada, y la
  procedure responde `ok: true` aunque la cookie no viniera.
- **Reintentos**: los reintentos son del **drenaje de emails**, no de las
  procedures. El backoff es exponencial sobre el número de intento
  (`backoffMs` en `drain-email-sending.ts`), con base de 30 s y tope de
  15 min; el tope de intentos es el de la fila (`emse_max_attempts`, que
  `create` copia de la política del kind: 5 para `otp`).
- **Tiempos**: el código OTP vive 10 minutos (`OTP_TTL_MS`), la sesión 30
  días (`SESSION_TTL_MS`) y se renueva cuando le quedan menos de 15
  (`SESSION_RENEWAL_THRESHOLD_MS`). La cookie usa el mismo `Max-Age` de 30
  días (`apps/api/src/http/auth/cookie.ts:SESSION_COOKIE_MAX_AGE_SECONDS`).
- **Entrega del email**: **at-least-once**. Una caída entre que el proveedor
  acepta el mensaje y que la fila queda cerrada devuelve la fila a la cola y
  la reenvía (`apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending`).
  Por eso el código del OTP puede llegar dos veces: la segunda verificación
  del mismo código ya no encuentra un `login` sin consumir y devuelve
  `invalid`.

## Observaciones

- El comentario de
  `apps/api/src/infrastructure/email/email-kind-policy.ts:EMAIL_KIND_POLICIES`
  dice que "la fila todavía no lo lleva" el presupuesto de intentos, pero la
  columna `emse_max_attempts` existe desde
  `apps/api/src/infrastructure/kysely/migrations/013_email_sending_max_attempts.ts`
  y `KyselyEmailSendingRepository.create` la escribe. El comentario quedó
  viejo; el comportamiento del worker es el que dice el comentario.
- El `Set-Cookie` que renueva el `Max-Age` de la cookie sólo lo escribe la
  procedure `auth.session`. Las demás requests autenticadas renuevan la
  sesión en la base sin renovar la cookie del navegador (ver
  [Estados — Hallazgos](states.md), punto 4).
