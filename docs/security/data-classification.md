---
title: Clasificación de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrations/**
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
  - apps/api/src/infrastructure/kysely/user-repository.ts
  - apps/api/src/infrastructure/kysely/email-sending-repository.ts
  - apps/api/src/infrastructure/kysely/client-repository.ts
  - apps/api/src/infrastructure/kysely/income-repository.ts
  - apps/api/src/infrastructure/kysely/expense-repository.ts
  - apps/api/src/infrastructure/kysely/transfer-repository.ts
  - apps/api/src/infrastructure/kysely/account-repository.ts
  - apps/api/src/application/auth/**
  - apps/api/src/application/email/enqueue-email.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/email/**
verified: 340e51f
status: current
---

# Clasificación de datos

## Clases

| Clase | Qué cubre |
|---|---|
| `público` | Datos sin ninguna sensibilidad (nombres de tipo, estados de tarea). |
| `interno` | Datos de negocio que no identifican a una persona (montos agregados, catálogos). |
| `personal` (PII) | Identifica o describe a una persona natural: email, nombre, teléfono, estudio. |
| `restringido` | Credenciales y datos financieros: códigos OTP, hashes de sesión, montos y cuentas. |

La columna `*_user_id` de cada tabla de dominio no es un dato que el usuario
ve, pero es el eje de aislamiento: ver [auth.md](auth.md).

## Inventario

| Dato | Clase | Dónde vive | Quién lo lee | Cifrado en reposo / tránsito | Retención / baja |
|---|---|---|---|---|---|
| Email del usuario (`user_email`) | personal | tabla `user`, `user_email` (UNIQUE) — `apps/api/src/infrastructure/kysely/database.ts:UserTable` | `apps/api/src/infrastructure/kysely/user-repository.ts:KyselyUserRepository.findByEmail` (login y seed), `findById` (perfil de sesión) | en tránsito: depende del TLS del despliegue — TBD; en reposo: TBD | `user_deleted_at` existe pero **ningún código lo escribe**: no hay baja de usuario |
| Perfil (`user_name`, `user_studio`, `user_theme`, `user_sino_emailverificado`, `user_accepted_terms_at`, `user_terms_version`) | personal | tabla `user` — `database.ts:UserTable` | `KyselyUserRepository.findById` / `findByEmail` (columnas `PROFILE_COLUMNS`), `updateProfile`, `updateTheme` | idem | idem |
| Código OTP (`logi_code`) | restringido | tabla `login`, **en claro** — `database.ts:LoginTable`, `migrations/001_initial.ts:up` | `apps/api/src/infrastructure/kysely/login-repository.ts:KyselyLoginRepository.findLatestByEmail` (que lo trae para compararlo), `incrementAttempts` | en reposo: **no hasheado**; en tránsito: depende del TLS del despliegue — TBD | **no hay borrado**: la fila vive para siempre (ver abajo) |
| Token de sesión hasheado (`sess_token_hash`) | restringido | tabla `session`, SHA-256 hexadecimal — `database.ts:SessionTable` | `KyselySessionRepository.findByTokenHash` (lookup de sesión) | en reposo: hasheado (SHA-256, sin sal — `apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher`) | soft delete (`sess_deleted_at`) en el logout (`KyselySessionRepository.softDelete`); no hay borrado físico ni barrido |
| Cola de emails (`emse_to`, `emse_subject`, `emse_body`, `emse_text`) | restringido | tabla `email_sending` — `database.ts:EmailSendingTable` | `KyselyEmailSendingRepository.claimBatch` (el worker), `create` (el encolado) | el cuerpo del email `otp` **contiene el código en claro** (`packages/email/src/otp-email.ts:renderOtpEmail`); en tránsito depende del transporte | **retención real** por variables de entorno (ver abajo) |
| Datos financieros (`inco_*`, `expe_*`, `tran_*`, `acco_*`) | restringido | tablas `income`, `expense`, `transfer`, `accounts` — `database.ts:IncomeTable`, `ExpenseTable`, `TransferTable`, `AccountsTable` | `apps/api/src/infrastructure/kysely/income-repository.ts`, `expense-repository.ts`, `transfer-repository.ts`, `account-repository.ts` (todas filtran por `*_user_id`) | en reposo: TBD; en tránsito: TBD | **soft delete** (`*_deleted_at`): la fila sigue en la base |
| Clientes (`clie_name`, `clie_email`, `clie_phone`, `clie_areaphone`) | personal | tabla `client` — `database.ts:ClientTable` | `apps/api/src/infrastructure/kysely/client-repository.ts:KyselyClientRepository.list` / `findById` / `update` | en reposo: TBD; en tránsito: TBD | **soft delete** (`clie_deleted_at`): la fila sigue en la base |

Otros campos con dato personal o financiero:

- `expense.expe_receipt_url` (`database.ts:ExpenseTable`): una URL de recibo
  asociada a un gasto; puede apuntar a un documento fuera del sistema.
- `project.proj_hourly_rate` (`database.ts:ProjectTable`): tarifa horaria del
  proyecto (restringido).
- `attachments.atta_s3id` (`database.ts:AttachmentTable`): la tabla existe
  (migración `002_tasks.ts`) pero el repositorio es un stub de Fase 2 y no se
  instancia en el composition root
  (`apps/api/src/http/composition-root.ts:createCompositionRoot`, comentario
  "KyselyAttachmentRepository NO se insta acá").

## Detalle por dato

### Email y perfil del usuario

`user.user_email` es la identidad del usuario: tiene constraint `UNIQUE` y
**no es editable** — `updateProfile` sólo escribe `user_name` y `user_studio`
(`apps/api/src/infrastructure/kysely/user-repository.ts:KyselyUserRepository.updateProfile`).
El perfil editable está acotado por el contrato
(`packages/contract/src/auth/contracts.ts:updateProfileInputSchema`: nombre de
1 a 120 caracteres, estudio de hasta 120 o `null`).

La tabla `user` tiene `user_deleted_at` y los repositorios lo leen
(`where("user_deleted_at", "is", null)`), pero **ninguna ruta de la aplicación
lo escribe**: no existe un caso de uso de baja de usuario. El dato del
usuario queda mientras exista la fila.

### Código OTP

El código se genera con `crypto.randomInt`
(`apps/api/src/infrastructure/crypto/otp-generator.ts:createOtpGenerator`) y
se guarda **en claro** en `login.logi_code` (`database.ts:LoginTable`:
`logi_code: string`). La comparación posterior es en tiempo constante
(`apps/api/src/infrastructure/crypto/secure-comparator.ts:createSecureComparator`),
pero el almacenamiento no está hasheado: un dump de la tabla `login` expone
los códigos de los últimos meses.

**La tabla `login` no tiene borrado.** No hay `DELETE` sobre `login` en el
código de producción: los únicos borrados están en
`apps/api/src/infrastructure/kysely/test-cleanup.ts` (limpieza de tests). Las
filas se marcan como consumidas (`logi_consumed_at`), pero permanecen.

### Token de sesión

En `session` se guarda el SHA-256 del token, no el token
(`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher.hash`).
El token en claro vive únicamente en la cookie `HttpOnly` del navegador
(`apps/api/src/http/auth/cookie.ts:serializeSessionCookie`).

El logout marca la fila con `sess_deleted_at`
(`apps/api/src/infrastructure/kysely/session-repository.ts:KyselySessionRepository.softDelete`);
no hay borrado físico ni un barrido que purgue las sesiones viejas.

### Cola de emails

`email_sending` guarda el destinatario, el asunto, el cuerpo HTML y la
alternativa en texto plano. Para el kind `otp` el cuerpo **es el código OTP**
(`packages/email/src/otp-email.ts:renderOtpEmail` lo interpola en el HTML y
en el texto).

Sí hay **retención real** en esta tabla, y es la única del sistema:

| Variable | Default | Qué borra | Dónde |
|---|---|---|---|
| `EMAIL_QUEUE_CONTENT_RETENTION_MS` | `3_600_000` (1 h) | limpia `emse_body` (`= ''`) y `emse_text` (`= NULL`) de las filas terminales (`sent`, `failed`) | `apps/api/src/http/composition-root.ts:DEFAULT_CONTENT_RETENTION_MS` → `runEmailQueueRetention` → `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.purgeExpired` |
| `EMAIL_QUEUE_ROW_RETENTION_MS` | `2_592_000_000` (30 d) | borra la fila entera | `apps/api/src/http/composition-root.ts:DEFAULT_ROW_RETENTION_MS` → `KyselyEmailSendingRepository.purgeExpired` |

El barrido corre en el sweeper periódico
(`apps/api/src/http/composition-root.ts:startEmailSweeper`), con la fila
borrada nunca antes que su contenido
(`rowTtlMs: Math.max(..., contentTtlMs)`).

> `> Inferred: la intención de `DEFAULT_CONTENT_RETENTION_MS` es que "el código
> OTP en claro no sobrevive más que esto", según el comentario del propio
> composition root: el código vive 10 minutos y una hora es seis veces su
> vida. En la práctica el código **también** queda en `login.logi_code`, que
> no se borra nunca — la retención de la cola no lo cubre.

### Datos financieros

`income`, `expense`, `transfer` y `accounts` guardan montos
`NUMERIC(19,4)`, moneda (`curr_id`), fecha y, en el gasto, la URL del recibo
(`expe_receipt_url`). Todos los repositorios filtran por `*_user_id` y por
`*_deleted_at IS NULL`.

La baja es **soft delete en todos los casos**: la fila se marca
(`inco_deleted_at`, `expe_deleted_at`, `tran_deleted_at`, `acco_deleted_at`)
y deja de ser visible para la aplicación, pero permanece legible con acceso
directo a la base. No hay un job de purga ni una política de retención
aplicada.

### Clientes

`client` guarda nombre, email, teléfono (`clie_phone`) y `clie_areaphone`
(la columna existe en el esquema y el contrato no la documenta), y es dato de
**terceros** (no del titular de la cuenta): lo captura el usuario en su CRM.
La baja es soft delete (`clie_deleted_at`).

## Cifrado

| Canal | Qué hace el código | Estado |
|---|---|---|
| Navegador → API | La cookie lleva `Secure` salvo `SESSION_COOKIE_SECURE=false` (`apps/api/src/http/auth/cookie.ts:isSecureCookie`); el token viaja en un `HttpOnly` que el JS de la página no puede leer | depende de que el despliegue esté detrás de HTTPS |
| API → Postgres | `apps/api/src/infrastructure/kysely/database.ts:createDatabase` abre el pool con `new Pool({ connectionString: url })`: **no fija opciones de TLS** | depende de `DATABASE_URL` / entorno — TBD |
| API → SMTP | `apps/api/src/infrastructure/email/parse-smtp-url.ts:parseSmtpUrl` activa `secure` sólo con esquema `smtps://` o puerto 465; con `smtp://` la conexión es plana | TBD según la URL de producción |
| API → SES | el SDK de AWS (`@aws-sdk/client-sesv2`) habla HTTPS; `apps/api/src/infrastructure/email/ses-email-sender.ts:createSesClient` no desactiva la verificación del certificado | HTTPS |
| SNS → API (webhook) | el endpoint es HTTPS y el sobre va firmado; el certificado de firma se descarga de `sns.<region>.amazonaws.com` con timeout y tope de tamaño (`apps/api/src/http/webhooks/sns-signature.ts:createCertificateResolver`) | HTTPS + firma |

**En reposo no hay cifrado aplicado por la aplicación**: no hay cifrado de
columna, no hay KMS, no hay pgcrypto. Si el volumen de Postgres está cifrado,
eso lo decide la infraestructura, no este código.

## Logs y datos sensibles

Dos controles explícitos en el código:

- El logger del drenaje de emails **sólo recibe ids y contadores**, nunca
  `to`, `subject` ni `body` (`apps/api/src/http/composition-root.ts:EmailDrainLogger`
  y el comentario "nunca `to`, `subject` ni `body` (PRD §9)").
- La URL de SMTP se loguea sin credenciales:
  `apps/api/src/http/composition-root.ts:describeSmtpTarget` y
  `apps/api/src/infrastructure/email/parse-smtp-url.ts:redactUrlUserinfo`.

## DPA y alcance de cumplimiento

**TBD (owner: TBD)**.

El repositorio no contiene un acuerdo de tratamiento de datos (DPA), ni una
política de retención, ni una clasificación formal, ni un inventario de
encargados (subprocesadores) más allá de SMTP y SES.

Lo que el código sí permite afirmar: el sistema es **multi-tenant por usuario**
(una fila de `user` por email, todas las tablas de dominio filtradas por
`*_user_id`), no multi-tenant por organización, y el único traspaso de datos a
terceros es el envío de emails por SMTP/SES y la recepción de eventos de
entrega de SES.

## Open questions

- ¿Cuál es la política de retención de la tabla `login`? Hoy los códigos OTP
  en claro se acumulan indefinidamente. `owner: TBD`.
- ¿Cuál es la política de retención de la tabla `session`? Hoy el logout sólo
  marca `sess_deleted_at` y no hay purga de sesiones vencidas. `owner: TBD`.
- ¿Se va a hashear el código OTP en `login` (como se hace con el token de
  sesión) o se acepta el riesgo del almacenamiento en claro? `owner: TBD`.
- ¿Existe un derecho de baja de usuario (GDPR/LOPD) que exija borrar o
  anonimizar la fila de `user` y sus datos derivados? Hoy `user_deleted_at` no
  lo escribe nadie. `owner: TBD`.
- ¿Los soft deletes (`client`, `income`, `expense`, `transfer`, `accounts`,
  `session`) deben pasar a borrado físico o a anonimización? `owner: TBD`.
- ¿Qué dato se considera "dato financiero" a efectos regulatorios y cuál es el
  plazo de conservación de los movimientos? `owner: TBD`.
- ¿Hay DPA firmado con el proveedor de hosting, con SMTP y con AWS/SES, y qué
  subprocesadores se declaran? `owner: TBD`.
- ¿El cifrado en reposo del volumen de Postgres y de los backups está a cargo
  de la infraestructura? Hace falta confirmación operativa: `owner: TBD`.
- ¿La URL de SMTP de producción usa `smtps://` o puerto 465? El código no lo
  exige: depende de la configuración. `owner: TBD`.
- ¿El `expe_receipt_url` puede apuntar a un bucket con documentos que amplía
  la superficie de datos? Hace falta definir quién controla ese
  almacenamiento: `owner: TBD`.
