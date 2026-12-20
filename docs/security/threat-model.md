---
title: Modelo de amenazas (STRIDE)
owner: TBD
sources:
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/rpc-context.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/http/auth/**
  - apps/api/src/http/webhooks/**
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/application/auth/**
  - apps/api/src/application/email/enqueue-email.ts
  - apps/api/src/infrastructure/crypto/**
  - apps/api/src/infrastructure/email/**
  - apps/api/src/infrastructure/kysely/**
  - packages/contract/src/auth/contracts.ts
  - packages/email/src/otp-email.ts
verified: 340e51f
status: current
---

# Modelo de amenazas (STRIDE)

## Límites de confianza

```mermaid
flowchart LR
    subgraph Navegador
        UI[apps/web · Nuxt SSR:false]
    end
    subgraph API
        N[Nitro / H3]
        R[Servidor oRPC]
        W[Endpoint /webhooks/ses]
        D[Drenaje de emails]
    end
    subgraph Datos
        PG[(Postgres 17)]
    end
    subgraph Terceros
        SM[SMTP o SES]
        SNS[SNS · topic de SES]
    end

    UI -- "POST /rpc/** · cookie crm_session" --> N
    N --> R
    R --> PG
    R --> D
    D -- "correo con el OTP" --> SM
    SM --> U2[Buzón del usuario]
    SNS -- "eventos de entrega (firmados)" --> W
    W --> PG
```

Cuatro límites:

1. **Navegador → API**: red no confiable, cliente hostil. Todo lo que llega
   por `POST /rpc/**` es entrada no confiable.
2. **API → Postgres**: la API es el único cliente de la base; la base confía
   en ella.
3. **API → SMTP/SES**: salida de correo. El código OTP viaja hacia un tercero
   y después hacia el buzón del usuario.
4. **SES/SNS → API (`POST /webhooks/ses`)**: endpoint público que recibe
   eventos firmados desde Internet.

> `> Inferred: el límite "navegador → API" incluye a cualquier cliente HTTP,
> no sólo a la SPA: el API no exige un `Origin` de la allowlist para servir
> requests, y `WEB_ORIGINS` sólo gobierna el preflight y el
> `Access-Control-Allow-Origin`. El control efectivo de quién puede llamar
> al API es la cookie de sesión, no el origen.

## 1. Navegador → API

| Amenaza (STRIDE) | Ejemplo | Control en el código | Hueco / acción |
|---|---|---|---|
| **S** Spoofing | Un atacante se hace pasar por un usuario con el token de sesión robado | El token es un UUIDv7 y se busca por su SHA-256 (`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher`); la sesión expira a los 30 días (`apps/api/src/application/auth/constants.ts:SESSION_TTL_MS`) y se renueva a los 15 (`SESSION_RENEWAL_THRESHOLD_MS`); el token no viaja en el cuerpo, sólo en la cookie `HttpOnly` (`apps/api/src/http/auth/auth-routes.ts:createAuthProcedures`) | No hay revocación de todas las sesiones ni lista de dispositivos: el logout sólo marca la fila (`KyselySessionRepository.softDelete`). **Riesgo abierto**: un token robado sobrevive 30 días |
| **T** Tampering | Modificar el cuerpo de una procedure para actuar sobre datos ajenos | El input se valida con los schemas zod del contrato antes de llegar al caso de uso (`packages/contract/src/auth/contracts.ts:requestOtpInputSchema`, `verifyOtpInputSchema`; validación de oRPC en `apps/api/src/http/rpc-server.ts:createRpcServer`); el `userId` sale de la sesión, nunca del input (`apps/api/src/http/request-user.ts:requireUserId`) | Ninguno observado en la capa de entrada |
| **T** Tampering | Fijar la identidad con el header `X-User-Id` | Los dos endpoints legacy que leen ese header exigen sesión y responden 401 sin ella (`apps/api/src/http/router.ts:createRpcHandler`, rama `legacyPath`); el router lo inyecta desde la cookie (`router.ts:withRequestHeader`) | Ninguno observado |
| **R** Repudiation | "No fui yo, fue otro" | El log de errores registra el error del servidor, no la request (`apps/api/src/http/error-mapping.ts:mapDomainErrorToStatus`) | **Riesgo abierto**: no hay log de auditoría de accesos (ni login exitoso, ni logout, ni acceso a datos). No hay más que contadores en el log del drenaje (`apps/api/src/http/composition-root.ts:EmailDrainLogger`) |
| **I** Information disclosure | Filtrar datos de otro usuario | Aislamiento por filtrado de columna en los repositorios (`apps/api/src/infrastructure/kysely/client-repository.ts:KyselyClientRepository.list` y equivalentes); los errores internos no exponen el mensaje del driver (`error-mapping.ts:mapDomainErrorToStatus` devuelve `INTERNAL_SERVER_ERROR` genérico) | `GET /health` es público y devuelve las cifras de la cola de emails (`apps/api/src/http/composition-root.ts:healthPayload`: `pending`, `processing`, `failed`, `oldestClaimableAgeMs`). Sólo contadores, sin PII, pero es información operacional expuesta |
| **I** Information disclosure | Robar el OTP de otra persona | El OTP se manda sólo al email registrado; el código de la fila `login` **está en claro** (`database.ts:LoginTable`) | Ver [data-classification.md](data-classification.md): la tabla `login` no se borra nunca |
| **D** Denial of service | Pedir miles de OTPs | Límite de tasa por email: 3 pedidos por hora (`apps/api/src/application/auth/constants.ts:RATE_LIMIT_MAX_ATTEMPTS` / `RATE_LIMIT_WINDOW_MS`, aplicado en `apps/api/src/application/auth/request-otp.ts:RequestOtp.execute`) | **Riesgo abierto**: el límite es por email, no por IP ni global: un atacante puede pedir códigos para muchos emails distintos |
| **E** Elevation of privilege | Crear una sesión sin validar el código | La comparación del OTP es en tiempo constante (`apps/api/src/infrastructure/crypto/secure-comparator.ts:createSecureComparator`); el login se marca consumido en la misma transacción que crea la sesión (`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`) | Ver la fila de brute force del OTP más abajo |

### Controles del borde del navegador (verificados)

- **Cookie**: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` salvo
  `SESSION_COOKIE_SECURE=false`, `Max-Age` 30 días
  (`apps/api/src/http/auth/cookie.ts:sessionCookieAttributes`,
  `cookie.ts:isSecureCookie`, `cookie.ts:SESSION_COOKIE_MAX_AGE_SECONDS`).
- **CORS con allowlist**: los orígenes vienen de `WEB_ORIGINS` (lista separada
  por comas), `credentials: true`, `allowedHeaders: ["Content-Type","Authorization"]`
  (`apps/api/src/http/composition-root.ts:createCompositionRoot`). Nunca `*`.
  El default del código es `http://localhost:5175`.
- **Token fuera del cuerpo**: `auth.verifyOtp` devuelve `{ verdict }`; el
  token viaja en el `Set-Cookie` (`apps/api/src/http/auth/auth-routes.ts:createAuthProcedures`).
- **Identidad por procedure**: `requireUserId(context)` lanza `Unauthorized`
  sin sesión (`apps/api/src/http/request-user.ts:requireUserId`); el 401 sale
  de la tabla de códigos (`apps/api/src/http/error-mapping.ts:STATUS_BY_CODE`).
- **Sin CSRF explícito**: no hay token CSRF en el contrato ni en el código. La
  mitigación es `SameSite=Lax` en la cookie más la allowlist de CORS.

### Riesgos abiertos del borde del navegador

- **Sin cabeceras de seguridad HTTP**: no hay `Content-Security-Policy`,
  `X-Frame-Options` ni `Strict-Transport-Security` en el código
  (`apps/` y `packages/` no contienen ninguna de esas cabeceras). Si el
  frontend y la API se sirven en el mismo origen, la CSP depende del servidor
  de estáticos, que no está en este repositorio. `owner: TBD`.
- **Sin token CSRF**: la protección depende de `SameSite=Lax` y de CORS.
  Si algún día la cookie se sirve con `SameSite=None` (por ejemplo para
  separar los orígenes del frontend y la API), hace falta un token CSRF
  explícito. `owner: TBD`.
- **Brute force del OTP**: cada fila de `login` admite 5 intentos
  (`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`, literal
  `login.attempts >= 5`), pero un `auth.requestOtp` nuevo crea una fila
  nueva con `attempts = 0` y es la que se consulta
  (`apps/api/src/infrastructure/kysely/login-repository.ts:KyselyLoginRepository.findLatestByEmail`).
  Con el límite de 3 pedidos por hora, un atacante obtiene 15 intentos por
  hora y por email. No hay límite por IP ni global. `owner: TBD`.
- **El número de intentos de verificación es un literal en el caso de uso**,
  no una constante compartida: no está en
  `apps/api/src/application/auth/constants.ts`. `owner: TBD`.

## 2. API → Postgres

| Amenaza (STRIDE) | Ejemplo | Control en el código | Hueco / acción |
|---|---|---|---|
| **S** Spoofing | Conectarse a una base ajena | La URL viene de `DATABASE_URL`/`TEST_DATABASE_URL` (`apps/api/src/http/composition-root.ts:createCompositionRoot`) | **Riesgo abierto**: `apps/api/src/infrastructure/kysely/database.ts:createDatabase` abre el pool con `new Pool({ connectionString: url })` sin fijar opciones de TLS: el cifrado en tránsito depende de la URL/configuración, no del código |
| **T** Tampering | Escribir filas de otro usuario | Cada repositorio filtra por `*_user_id` y por `*_deleted_at IS NULL` (`apps/api/src/infrastructure/kysely/client-repository.ts`, `income-repository.ts`, `expense-repository.ts`, `transfer-repository.ts`, `account-repository.ts`); las escrituras de auth van en transacción (`apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute`) | Ninguno observado |
| **T** Tampering | Inyección SQL | Todo el acceso es Kysely con queries parametrizadas; no hay SQL concatenado por input del usuario | Ninguno observado |
| **R** Repudiation | "Yo no borré esa fila" | Las bajas son soft delete con timestamp (`clie_deleted_at`, `inco_deleted_at`, `expe_deleted_at`, `tran_deleted_at`, `acco_deleted_at`, `sess_deleted_at`) | **Riesgo abierto**: no hay auditoría de quién hizo qué; el timestamp no identifica al actor |
| **I** Information disclosure | Leer la base por una inyección | Los mensajes de error internos no se filtran (`apps/api/src/http/error-mapping.ts:mapDomainErrorToStatus`); la base no tiene RLS | **Riesgo abierto**: el aislamiento entre usuarios depende por completo de la aplicación. Si alguien obtiene una sesión de un usuario, tiene acceso a todo lo de ese usuario (que es lo esperado) pero no hay una segunda barrera en la base |
| **D** Denial of service | Agotar el pool | El pool es el de `pg` con la configuración por defecto; el drenaje de emails reclama lotes de 10 con lease (`apps/api/src/infrastructure/email/drain-email-sending.ts:DEFAULT_CHUNK_SIZE`, `DEFAULT_LEASE_MS`) | **Riesgo abierto**: no hay tope de conexiones ni de tiempo de consulta configurados en el código |
| **E** Elevation of privilege | Escalar de un usuario a otro | No hay roles; el `userId` nunca viene del input (`apps/api/src/http/request-user.ts:requireUserId`) | Ver [auth.md](auth.md): no existe RBAC; el modelo es multi-tenant por usuario |

### Datos sensibles en la base

- Token de sesión **hasheado** (`sess_token_hash`, SHA-256).
- Código OTP **en claro** (`logi_code`) y **sin borrado** — ver
  [data-classification.md](data-classification.md).
- Contenido de los emails en cola, con retención real por variables de
  entorno (`EMAIL_QUEUE_CONTENT_RETENTION_MS`,
  `EMAIL_QUEUE_ROW_RETENTION_MS`,
  `apps/api/src/http/composition-root.ts:DEFAULT_CONTENT_RETENTION_MS`).

## 3. API → SMTP / SES

| Amenaza (STRIDE) | Ejemplo | Control en el código | Hueco / acción |
|---|---|---|---|
| **S** Spoofing | Un intermediario se hace pasar por el servidor SMTP | `parseSmtpUrl` sólo acepta `smtp:`/`smtps:` y activa `secure` con `smtps://` o puerto 465 (`apps/api/src/infrastructure/email/parse-smtp-url.ts:parseSmtpUrl`); las credenciales no se loguean (`parse-smtp-url.ts:redactUrlUserinfo`, `apps/api/src/http/composition-root.ts:describeSmtpTarget`) | **Riesgo abierto**: con `smtp://` el transporter se construye con `secure: false` y sin `requireTLS` (`apps/api/src/infrastructure/email/smtp-email-sender.ts:buildDefaultTransporter`), o sea que el STARTTLS queda en manos del servidor. No está en el código si el SMTP de producción lo exige: `owner: TBD` |
| **T** Tampering | Modificar el OTP en tránsito | TLS según el esquema de la URL (fila anterior) | Ídem |
| **R** Repudiation | "No mandé ese correo" | El log del drenaje no dice ni destinatario, ni asunto, ni cuerpo (`apps/api/src/http/composition-root.ts:EmailDrainLogger`); la fila guarda el estado y el `provider_ref` del proveedor (`apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.markSentBatch`) | El log no registra el `to`: para soporte hay que ir a la fila, que se purga a los 30 días |
| **I** Information disclosure | Filtrar el contenido de los emails | El logger del drenaje está limitado a ids y contadores por diseño (comentario "PRD §9" en `composition-root.ts:EmailDrainLogger`) | El contenido **sí** queda en la fila `email_sending` (con el OTP en claro) hasta la retención: ver `data-classification.md` |
| **D** Denial of service | La cola crece sin drenarse | El worker reclama con `FOR UPDATE SKIP LOCKED` y leases (`KyselyEmailSendingRepository.claimBatch`); los leases vencidos se liberan (`releaseExpiredLeases`); hay un tope por corrida (`composition-root.ts:EmailDrainWorker`, `limit: 100`) | El barrido es **periódico y de un solo proceso**: no hay cola distribuida. El propio código avisa que un SMTP mal configurado no tumba el arranque pero deja la cola esperando (`composition-root.ts:createCompositionRoot`, rama `catch`) |
| **E** Elevation of privilege | Usar la identidad de otro para enviar | El remitente sale de la política del kind (`apps/api/src/infrastructure/email/email-kind-policy.ts:EMAIL_KIND_POLICIES`), no del input | Un kind sin política falla antes de escribir (`emailKindPolicy` lanza `UnknownEmailKindError`) |

## 4. SES/SNS → API (`POST /webhooks/ses`)

El endpoint **sólo se monta si hay `SES_EVENTS_TOPIC_ARN`**
(`apps/api/src/http/composition-root.ts:createCompositionRoot`, rama
`eventsTopicArn`); sin ese ARN el endpoint no existe y se avisa por log. Es
decir: no hay un endpoint de callbacks abierto por omisión.

| Amenaza (STRIDE) | Ejemplo | Control en el código | Hueco / acción |
|---|---|---|---|
| **S** Spoofing | Forjar un evento de entrega | Se verifica la firma del sobre SNS (`apps/api/src/http/webhooks/sns-signature.ts:verifySnsSignature`), con la cadena canónica de SNS (`canonicalString`) y el algoritmo según `SignatureVersion` (sha1/sha256) | La firma versión 1 usa **SHA-1** (`sns-signature.ts:verifySnsSignature`): es lo que define el protocolo de SNS, no una elección del proyecto |
| **S** Spoofing | Usar un certificado de otro | El certificado de firma sólo se acepta si viene de `sns.<región>.amazonaws.com`, por HTTPS, sin userinfo y en el puerto 443 (`apps/api/src/http/webhooks/sns-signature.ts:isSnsSigningCertUrl`) | **Riesgo abierto**: no hay revocación (ni CRL ni OCSP); la cache de certificados vive 1 h (`sns-signature.ts:createCertificateResolver`, `CERTIFICATE_TTL_MS`) |
| **T** Tampering | Alterar el `eventType` o el `messageId` | La firma cubre el mensaje; si no valida, el handler responde 403 (`apps/api/src/http/webhooks/ses-events.ts:createSesEventsHandler`, rama `verified`) | Ninguno observado |
| **T** Tampering | Forzar un estado de entrega falso | Sólo se acepta el `TopicArn` configurado (`ses-events.ts:createSesEventsHandler`, rama `envelope.TopicArn !== deps.expectedTopicArn` → 403); lo que se escribe es `emse_delivery`, no el estado de la cola (`apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.recordDeliveryOutcome`) | Ninguno observado |
| **R** Repudiation | Registrar dos veces el mismo evento | Deduplicación por `messageId + eventType + timestamp` (`apps/api/src/http/webhooks/ses-events.ts:createDeliveryDedupe`) | La dedupe es **en memoria y por proceso**: con más de una instancia, el mismo evento puede registrarse en dos. No hay tabla de eventos procesados |
| **I** Information disclosure | El webhook lee datos ajenos | El handler sólo escribe `emse_delivery` de la fila que casa por `provider_ref` (`recordDeliveryOutcome`); el log lleva sólo `providerRef` (`ses-events.ts:createSesEventsHandler`, rama `!matched`) | Ninguno observado |
| **D** Denial of service | Reenviar eventos o confirmaciones | Confirmación de suscripción sólo contra URLs HTTPS de `*.amazonaws.com` (`apps/api/src/http/webhooks/sns-signature.ts:isAmazonHttpsUrl`); descarga del certificado con timeout de 5 s, tope de 64 KB y sin redirecciones (`sns-signature.ts:createCertificateResolver`) | La descarga del certificado es una llamada saliente por URL del sobre: SSRF acotado al host de SNS, pero cada request paga un fetch externo |
| **D** Denial of service | Inundar de eventos válidos | Si el evento no encuentra su fila, el handler responde **503** para que SNS reintente (`ses-events.ts:createSesEventsHandler`, rama `!matched`) | Reintentos de un evento que nunca va a encontrar su fila: la cola de reintentos la maneja SNS |

### Qué valida realmente el webhook de SES

Resumen de `apps/api/src/http/webhooks/ses-events.ts:createSesEventsHandler`, en
orden:

1. El cuerpo tiene que ser un sobre SNS con los campos obligatorios
   (`apps/api/src/http/webhooks/sns-signature.ts:parseSnsEnvelope`); si no,
   `400`.
2. `TopicArn` tiene que ser exactamente el configurado; si no, `403`.
3. La firma tiene que validar contra el certificado de firma; si no, `403`.
4. `SubscriptionConfirmation` → se confirma la suscripción contra una URL
   HTTPS de `*.amazonaws.com` y se responde `200`.
5. Un tipo que no sea `Notification` (baja de suscripción) → `200` sin
   registrar.
6. Se parsea el `eventType` de SES y se traduce al vocabulario de la cola
   (`deliveryOf`); lo que no está en la tabla no se registra.
7. Dedupe por clave (`messageId|eventType|timestamp`).
8. `recordDeliveryOutcome` escribe `emse_delivery`; si no encuentra la fila,
   `503` para reintentar.

**Lo que NO hace**: no reenvía correos, no devuelve una fila a la cola, no
resuelve el destinatario, no toca el estado de la cola
(`ses-events.ts`, comentario de cabecera). La autenticación del endpoint es
**la firma**, no un secreto compartido.

## Controles verificados (resumen)

| Control | Dónde |
|---|---|
| Allowlist de CORS con `WEB_ORIGINS` y `credentials: true` | `apps/api/src/http/composition-root.ts:createCompositionRoot` |
| Cookie `HttpOnly` + `SameSite=Lax` + `Secure` condicional + `Max-Age` 30 d | `apps/api/src/http/auth/cookie.ts` |
| Token de sesión hasheado (SHA-256) y nunca en el cuerpo de la respuesta | `apps/api/src/infrastructure/crypto/token-hasher.ts`, `apps/api/src/http/auth/auth-routes.ts` |
| Comparación del OTP en tiempo constante | `apps/api/src/infrastructure/crypto/secure-comparator.ts` |
| TTL del OTP de 10 minutos y máximo de intentos por fila | `apps/api/src/application/auth/constants.ts:OTP_TTL_MS`, `apps/api/src/application/auth/verify-otp.ts` |
| Límite de tasa de pedidos de OTP por email | `apps/api/src/application/auth/constants.ts:RATE_LIMIT_MAX_ATTEMPTS`, `apps/api/src/application/auth/request-otp.ts` |
| Validación zod del contrato en la entrada de cada procedure | `packages/contract/src/auth/contracts.ts`, `apps/api/src/http/rpc-server.ts:createRpcServer` |
| `requireUserId` por procedure y 401 explícito en los endpoints legacy | `apps/api/src/http/request-user.ts`, `apps/api/src/http/router.ts` |
| Aislamiento por filtrado de columna `*_user_id` | `apps/api/src/infrastructure/kysely/client-repository.ts` y equivalentes |
| No se filtran mensajes de error internos | `apps/api/src/http/error-mapping.ts:mapDomainErrorToStatus` |
| Logs de email sin destinatario, asunto ni cuerpo | `apps/api/src/http/composition-root.ts:EmailDrainLogger` |
| Credenciales de SMTP fuera de los logs | `apps/api/src/infrastructure/email/parse-smtp-url.ts:redactUrlUserinfo` |
| Verificación de firma y de topic del webhook de SES | `apps/api/src/http/webhooks/ses-events.ts`, `apps/api/src/http/webhooks/sns-signature.ts` |
| Retención real del contenido de la cola de emails | `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.purgeExpired` |

## Open questions

- ¿El despliegue sirve la API y el frontend en el mismo origen? De eso
  depende si la CSP y las cabeceras de seguridad las pone un servidor que no
  está en este repositorio. `owner: TBD`.
- ¿Hay un rate limit por IP (o en el proxy de entrada) además del límite por
  email de `auth.requestOtp`? No hay nada en el código. `owner: TBD`.
- ¿Se acepta el riesgo del código OTP en claro en la tabla `login` (que no se
  borra nunca) o se hashea? `owner: TBD`.
- ¿Se acepta que no exista revocación de sesiones más allá del logout, ni
  auditoría de accesos? `owner: TBD`.
- ¿Se acepta que la dedupe de eventos de SES sea en memoria (una instancia por
  proceso)? Si la API corre con más de una réplica, hace falta una tabla de
  eventos procesados. `owner: TBD`.
- ¿La API se expone a Internet directamente o detrás de un proxy/WAF? De eso
  depende el modelo de DoS y de spoofing por IP. `owner: TBD`.
- ¿El SMTP de producción usa `smtps://` o puerto 465 y exige STARTTLS? El
  código no lo exige. `owner: TBD`.
- ¿Hay una política de vida del token de sesión? El token es un UUIDv7
  (`apps/api/src/infrastructure/crypto/id-generator.ts:createIdGenerator`): su
  entropía viene del timestamp y de los bits aleatorios del UUID, y la
  validez la manda la fila de `session` (30 días), no el token. Hay que
  confirmar si eso alcanza para el modelo de amenazas. `owner: TBD`.
