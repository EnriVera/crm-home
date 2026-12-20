---
title: Autenticación — modelo de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/010_profile_due_date_and_data_colors.ts
  - apps/api/src/infrastructure/kysely/login-repository.ts
  - apps/api/src/infrastructure/kysely/session-repository.ts
  - apps/api/src/infrastructure/kysely/user-repository.ts
  - apps/api/src/domain/ports/login-repository.ts
  - apps/api/src/domain/ports/session-repository.ts
  - apps/api/src/domain/ports/user-repository.ts
verified: 340e51f
status: current
---

# Modelo de datos — autenticación y cuenta

Tres tablas: `user` (la cuenta), `login` (el código OTP pedido) y `session`
(la sesión abierta). Las tres nacen en
`apps/api/src/infrastructure/kysely/migrations/001_initial.ts:up`; `user_studio`
se agrega después en
`apps/api/src/infrastructure/kysely/migrations/010_profile_due_date_and_data_colors.ts:up`
(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS user_studio TEXT`).

Las formas de las tablas están en
`apps/api/src/infrastructure/kysely/database.ts:UserTable`, `LoginTable` y
`SessionTable`.

```mermaid
erDiagram
    "user" ||--o{ session : "sesiones abiertas"
    login {
        uuid logi_id PK
        text logi_email
        text logi_code
        timestamptz logi_expires_at
        smallint logi_attempts
        timestamptz logi_created_at
        timestamptz logi_consumed_at
    }
    session {
        uuid sess_id PK
        uuid sess_user_id FK
        text sess_token_hash
        timestamptz sess_expires_at
        timestamptz sess_created_at
        timestamptz sess_deleted_at
    }
    "user" {
        uuid user_id PK
        text user_email UK
        text user_name
        text user_theme
        text user_studio
        smallint user_sino_emailverificado FK
        timestamptz user_accepted_terms_at
        text user_terms_version
        timestamptz user_created_at
        timestamptz user_updated_at
        timestamptz user_deleted_at
    }
```

> `login` no tiene FK a `user`: el código OTP es previo a la cuenta. La
> relación entre un `login` y el `user` que produce es **el email**
> (`login.logi_email = user.user_email`), resuelta en
> `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` con
> `userRepository.findByEmail(email, trx)`.

## Diccionario de datos

### `user`

| Campo | Tipo | Significado | Valores válidos | Quién lo escribe |
|---|---|---|---|---|
| `user_id` | `UUID` PK | Identificador de la cuenta | UUIDv7 (`apps/api/src/infrastructure/crypto/id-generator.ts:createIdGenerator`) | `KyselyUserSeedService.seed` |
| `user_email` | `TEXT` NOT NULL UNIQUE | Identidad de la cuenta: es el email que se verifica por OTP y el que se usa para pedir un código | Email normalizado con `trim().toLowerCase()` (`apps/api/src/application/auth/request-otp.ts:RequestOtp.execute`); único (constraint `UNIQUE` de `001_initial.ts:up`) | `KyselyUserSeedService.seed` (con el email normalizado); **nunca** se edita (`KyselyUserRepository.updateProfile` no lo toca) |
| `user_name` | `TEXT` NOT NULL | Nombre visible de la persona | Texto de 1 a 120 caracteres (`update-profile.ts:NAME_MAX`, validado por el contrato `updateProfileInputSchema`) | `seed` (la parte del email antes de `@`); `KyselyUserRepository.updateProfile` |
| `user_theme` | `TEXT` NOT NULL DEFAULT `'system'` | Preferencia de tema de la cuenta | `light`, `dark`, `system` — los valida el contrato (`themeSettingSchema`) y `UpdateTheme` (`ALLOWED_THEMES`). **La base no impone el conjunto**: `001_initial.ts:up` crea la columna sin `CHECK` | `seed` (`"system"`); `KyselyUserRepository.updateTheme` |
| `user_studio` | `TEXT` NULL | Estudio del usuario (perfil editable). `NULL` = sin definir | `NULL` o texto de hasta 120 caracteres (`update-profile.ts:STUDIO_MAX`); el string vacío se guarda como `NULL` (`UpdateProfile.execute`) | `KyselyUserRepository.updateProfile`; `seed` lo deja sin definir (`NULL`) |
| `user_sino_emailverificado` | `SMALLINT` NOT NULL DEFAULT 0, FK a `sino(sin_id)` | Indicador de email verificado | `0` = No / Inactive / Pending, `1` = Yes / Active / Sent (los dos valores del lookup `sino`, `001_initial.ts:up`) | `seed` escribe `1` (el OTP verificado es la verificación); `KyselyUserRepository.markEmailVerified` escribe `1` |
| `user_accepted_terms_at` | `TIMESTAMPTZ` NULL | Momento de la aceptación de los términos | `NULL` o una fecha | `seed` escribe el momento del alta |
| `user_terms_version` | `TEXT` NULL | Versión de los términos aceptados | `NULL` o `"1.0"` (única versión que escribe el código) | `seed` escribe `"1.0"` |
| `user_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Alta de la cuenta | — | Nadie: lo pone el default de la base |
| `user_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Última modificación del perfil | — | `KyselyUserRepository.updateTheme`, `updateProfile` y `markEmailVerified` (los tres escriben `new Date()`) |
| `user_deleted_at` | `TIMESTAMPTZ` NULL | Baja lógica de la cuenta | `NULL` o una fecha | **Nadie**: `UserRepository` no expone `softDelete` y las consultas filtran `user_deleted_at IS NULL` (`KyselyUserRepository.findById`, `findByEmail`) |

### `login`

Una fila por **pedido** de código OTP (no por intento de verificación).

| Campo | Tipo | Significado | Valores válidos | Quién lo escribe |
|---|---|---|---|---|
| `logi_id` | `UUID` PK | Identificador del código pedido | UUIDv7 | `RequestOtp.execute` |
| `logi_email` | `TEXT` NOT NULL | Email al que se pidió el código | Email normalizado con `trim().toLowerCase()` | `RequestOtp.execute` |
| `logi_code` | `TEXT` NOT NULL | El código OTP de seis dígitos | Seis dígitos decimales con ceros a la izquierda (`crypto.randomInt(0, 1_000_000)` + `padStart(6, "0")`, `apps/api/src/infrastructure/crypto/otp-generator.ts:createOtpGenerator`); el contrato exige `/^\d{6}$/` (`otpCodeSchema`) | `RequestOtp.execute` |
| `logi_expires_at` | `TIMESTAMPTZ` NOT NULL | Instante en que el código deja de valer | `now + OTP_TTL_MS` (10 minutos, `apps/api/src/application/auth/constants.ts:OTP_TTL_MS`) | `RequestOtp.execute` |
| `logi_attempts` | `SMALLINT` NOT NULL DEFAULT 0 | Cantidad de verificaciones fallidas del código | Entero ≥ 0; el tope efectivo es 5 (`login.attempts >= 5` en `VerifyOtp.execute`) | `RequestOtp.execute` lo crea en 0; `KyselyLoginRepository.incrementAttempts` lo sube de a uno |
| `logi_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Cuándo se pidió el código | — | `RequestOtp.execute` lo escribe explícitamente |
| `logi_consumed_at` | `TIMESTAMPTZ` NULL | Cuándo se verificó el código. `NULL` = el código sigue sin usar | `NULL` o una fecha | `KyselyLoginRepository.markConsumed` (lo llama `VerifyOtp.execute` en la transacción que abre la sesión) |

Índices (`001_initial.ts:up`): `idx_login_email_created` sobre
`(logi_email, logi_created_at)`.

### `session`

Una fila por **login verificado**.

| Campo | Tipo | Significado | Valores válidos | Quién lo escribe |
|---|---|---|---|---|
| `sess_id` | `UUID` PK | Identificador de la sesión | UUIDv7 | `VerifyOtp.execute` |
| `sess_user_id` | `UUID` NOT NULL, FK a `user(user_id)` | Cuenta a la que pertenece la sesión | UUID de una cuenta existente | `VerifyOtp.execute` |
| `sess_token_hash` | `TEXT` NOT NULL | **Hash** del token de sesión: el token en claro nunca se guarda | SHA-256 en hexadecimal (`apps/api/src/infrastructure/crypto/token-hasher.ts:createTokenHasher.hash`). Índice único parcial `idx_session_token_hash` sobre las filas con `sess_deleted_at IS NULL` | `VerifyOtp.execute` |
| `sess_expires_at` | `TIMESTAMPTZ` NOT NULL | Instante en que la sesión deja de valer | `now + SESSION_TTL_MS` (30 días) al crearse; `now + SESSION_TTL_MS` en cada renovación | `VerifyOtp.execute` al crearla; `KyselySessionRepository.updateExpiresAt` en la renovación |
| `sess_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Cuándo se abrió la sesión | — | Nadie: lo pone el default de la base |
| `sess_deleted_at` | `TIMESTAMPTZ` NULL | Cierre lógico de la sesión. `NULL` = la sesión está viva | `NULL` o la fecha del logout | `KyselySessionRepository.softDelete` (lo llama `Logout.execute`) |

Índices (`001_initial.ts:up`): `idx_session_user` sobre `(sess_user_id)` y
`idx_session_token_hash` (único parcial) sobre `sess_token_hash` donde
`sess_deleted_at IS NULL`.

## Unidades y precisión

No aplica: la feature no maneja montos ni cantidades con unidad. Las dos
únicas magnitudes con ventana temporal son `logi_expires_at` (10 minutos) y
`sess_expires_at` (30 días), ambas en milisegundos desde el reloj del
proceso (`apps/api/src/domain/ports/clock.ts:Clock`).

## Retención

| Tabla | Qué se borra | Dónde |
|---|---|---|
| `login` | **Nada**: no hay borrado de filas de `login` en el código (ni en `KyselyLoginRepository` ni en el barrido de mantenimiento, que sólo toca `email_sending`). Un `login` verificado queda con `logi_consumed_at` y un `login` nunca verificado queda con `logi_expires_at` en el pasado | — |
| `session` | **Nada**: el cierre es lógico (`sess_deleted_at`), la fila queda | `KyselySessionRepository.softDelete` |
| `user` | **Nada**: `user_deleted_at` existe pero ningún código lo escribe | — |

La retención de la cola de emails (que es lo único que hoy se purga) la
describe el runbook [cola de emails trabada](../../operations/runbooks/cola-de-emails-trabada.md);
las ventanas están en
`apps/api/src/http/composition-root.ts:DEFAULT_CONTENT_RETENTION_MS` y
`DEFAULT_ROW_RETENTION_MS`.

## Hallazgos

1. **El código OTP se guarda en claro.** `login.logi_code` es el código de
   seis dígitos tal cual (`KyselyLoginRepository.create` inserta
   `logi_code: login.code`), al contrario que el token de sesión, que sí se
   guarda hasheado (`sess_token_hash`). Quien tenga lectura de la tabla
   `login` puede leer los códigos de acceso.

   > Inferred: el riesgo real depende de quién puede leer `login` (el mismo
   > rol de Postgres que ve `session`), así que el impacto es el de cualquier
   > lectura de la base. La comparación con la sesión sugiere que la
   > asymetría no es intencional.
2. **El tema no está restringido en la base.** `user_theme` se crea sin
   `CHECK` (`001_initial.ts:up`), pero dos comentarios del código —
   `apps/api/src/http/auth/auth-routes.ts:asThemeSetting` y
   `apps/api/src/application/auth/update-theme.ts:UpdateTheme.execute` —
   afirma que la base impone `user_theme IN ('light','dark','system')`. El
   único que lo restringe es el contrato zod; `UpdateTheme` lo vuelve a
   validar en la última línea de defensa. Una escritura directa a la base
   podría dejar un valor fuera del conjunto.
3. **`user_accepted_terms_at` y `user_terms_version` se escriben sin que
   exista una aceptación.** `KyselyUserSeedService.seed` los rellena con el
   momento del alta y `"1.0"`, y no hay ningún caso de uso ni procedure que
   registre una aceptación (`grep acceptedTermsAt` sobre `apps/` y `packages/`
   sólo encuentra el seed y los tipos del contrato).
4. **`user_deleted_at` y `session.deleted_at` no se limpian.** `user_deleted_at`
   no lo escribe nadie; `sess_deleted_at` sólo lo escribe el logout. Las
   tablas crecen sin límite (ver **Retención**).
