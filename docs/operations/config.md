---
title: Configuración por variables de entorno
owner: TBD
sources:
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/email/create-email-sender.ts
  - apps/api/src/infrastructure/otel/create-telemetry.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/test-db.ts
  - apps/api/src/infrastructure/email/smtp-email-sender.integration.test.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/web/nuxt.config.ts
  - apps/web/playwright.config.ts
  - apps/web/tests/e2e/helpers.ts
  - turbo.json
  - tools/workspace-consistency.test.ts
verified: 340e51f
status: current
---

# Configuración

Todas las variables de entorno que el código lee, con su default real, el
lugar donde se leen y su efecto. La tabla se armó **leyendo el código**, no
la plantilla de `.env`: el archivo `.env.example` de la raíz existe y está
versionado, pero no se leyó su contenido al verificar este documento (política
de acceso a archivos de entorno), así que la tabla de abajo es la que manda.

> Inferred: la plantilla `.env.example` de la raíz está desfasada respecto del
> código (declara menos variables de las que el proceso lee y ninguna de las
> nuevas de la cola de emails). Conviene regenerarla a partir de esta tabla.

## API (`apps/api`)

| Variable | Default | Efecto | Se lee en | ¿Secreto? | ¿En `globalEnv` de `turbo.json`? |
|---|---|---|---|---|---|
| `DATABASE_URL` | — (vacía) | URL de Postgres. Sin ella el composition root monta `/rpc/**` con `503 {"error":"Database not configured"}` y sólo queda `GET /health` | `apps/api/src/http/composition-root.ts` (`env.DATABASE_URL ?? env.TEST_DATABASE_URL ?? ""`), `apps/api/src/infrastructure/kysely/database.ts:335`, `apps/api/src/infrastructure/kysely/migrate.ts:6` | sí | sí |
| `TEST_DATABASE_URL` | — (obligatoria para los tests) | Base que usa la suite de integración. Si falta, la suite **falla** (no se saltea). Es también el fallback de `DATABASE_URL` en el composition root | `apps/api/src/infrastructure/kysely/test-db.ts:118` (`resolveTestDatabaseUrl`), `apps/api/src/http/composition-root.ts` | sí | sí |
| `NODE_ENV` | — | Si vale `test`, el drenaje de emails queda apagado (ni barrido ni envío bajo demanda) | `apps/api/src/http/composition-root.ts` | no | sí |
| `SESSION_COOKIE_SECURE` | `true` | Flag `Secure` de la cookie de sesión `crm_session`. Sólo se desactiva con el valor exacto `"false"` | `apps/api/src/http/auth/cookie.ts:24` | no | sí |
| `SMTP_URL` | — | URL del servidor SMTP. Su presencia (tras `trim`) elige el adapter SMTP; sin ella y sin `SES_FROM_EMAIL` cae al adapter de consola | `apps/api/src/http/composition-root.ts`, `apps/api/src/infrastructure/email/create-email-sender.ts` | sí (puede traer userinfo) | sí (`SMTP_*`) |
| `SMTP_HOST` | — | Se lee y se pasa al selector de sender, pero el selector **sólo** usa `SMTP_URL`: hoy no cambia nada | `apps/api/src/http/composition-root.ts`, `apps/api/src/infrastructure/email/create-email-sender.ts` (`EmailSenderEnv`) | no | sí (`SMTP_*`) |
| `SMTP_PORT` | — | Ídem `SMTP_HOST` | ídem | no | sí (`SMTP_*`) |
| `SMTP_USER` | — | Ídem `SMTP_HOST` | ídem | sí | sí (`SMTP_*`) |
| `SMTP_PASS` | — | Ídem `SMTP_HOST` | ídem | sí | sí (`SMTP_*`) |
| `SMTP_SECURE` | — | Ídem `SMTP_HOST` | ídem | no | sí (`SMTP_*`) |
| `SES_FROM_EMAIL` | — | Identidad verificada de SES. Su presencia (tras `trim`) elige el adapter de SES | `apps/api/src/http/composition-root.ts`, `apps/api/src/infrastructure/email/create-email-sender.ts` | no | **no** |
| `AWS_REGION` | `us-east-1` (`DEFAULT_SES_REGION`) | Región de SES | `apps/api/src/http/composition-root.ts`, `apps/api/src/infrastructure/email/create-email-sender.ts` | no | **no** |
| `SES_CONFIGURATION_SET` | — (sin configuration set) | Configuration set de SES, si el proyecto tiene uno | ídem | no | **no** |
| `SES_EVENTS_TOPIC_ARN` | — | Si está (tras `trim`) se monta `POST /webhooks/ses`; si no, el endpoint **no existe** y el arranque avisa por log | `apps/api/src/http/composition-root.ts` | no | **no** |
| `WEB_ORIGINS` | `http://localhost:5175` | Allowlist de CORS, separada por comas. El cliente oRPC manda `credentials: include`, así que el origin tiene que ser explícito (no `*`) | `apps/api/src/http/composition-root.ts` (`devCors`) | no | sí |
| `EMAIL_DRAIN_LOOP_ENABLED` | habilitado | `"false"` desactiva el barrido de la cola **y** el envío bajo demanda. Con `NODE_ENV=test` el drenaje está apagado igual | `apps/api/src/http/composition-root.ts` | no | sí (`EMAIL_DRAIN_*`) |
| `EMAIL_DRAIN_INTERVAL_MS` | `60000` | Cada cuánto corre el barrido. Un valor no numérico o no positivo cae al default | `apps/api/src/http/composition-root.ts` (`parseDrainIntervalMs`) | no | sí (`EMAIL_DRAIN_*`) |
| `EMAIL_QUEUE_CONTENT_RETENTION_MS` | `3600000` (una hora, `DEFAULT_CONTENT_RETENTION_MS`) | Ventana de retención del **contenido** de las filas terminales (limpia el código OTP en claro). Un valor no numérico o no positivo cae al default | `apps/api/src/http/composition-root.ts` (`parseRetentionMs`) | no | **no** |
| `EMAIL_QUEUE_ROW_RETENTION_MS` | `2592000000` (treinta días, `DEFAULT_ROW_RETENTION_MS`) | Ventana de retención de la **fila** terminal. El valor efectivo es `max(fila, contenido)`: una fila nunca se borra antes de que su contenido se limpie | `apps/api/src/http/composition-root.ts` | no | **no** |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | — (vacía) | Endpoint OTLP. Sin él (o vacío) la telemetría degrada a no-op sin inicializar el SDK | `apps/api/src/infrastructure/otel/create-telemetry.ts:14` | no | sí |

## Web (`apps/web`)

| Variable | Default | Efecto | Se lee en | ¿Secreto? | ¿En `globalEnv` de `turbo.json`? |
|---|---|---|---|---|---|
| `VITE_API_URL` | `http://localhost:3000` | Base del cliente oRPC: se le agrega `/rpc`. Se leen también `VITE_API_URL` de Vite (`import.meta.env`) | `apps/web/app/shared/vendor/orpc/client.ts:656` | no | **no** |
| `NUXT_PUBLIC_PRIMEUI_LICENSE` | `""` (`runtimeConfig.public.PRIMEUI_LICENSE`) | Llave de licencia de PrimeUI. Nuxt la expone por el runtime config público | `apps/web/nuxt.config.ts` (`runtimeConfig.public`) | sí | sí (`NUXT_PUBLIC_*`) |

## Tests y e2e

| Variable | Default | Efecto | Se lee en | ¿Secreto? | ¿En `globalEnv` de `turbo.json`? |
|---|---|---|---|---|---|
| `E2E_BASE_URL` | `http://localhost:5175` | `baseURL` de Playwright | `apps/web/playwright.config.ts:25` | no | sí |
| `MAILPIT_URL` | `http://localhost:8025` | URL de la UI de Mailpit que usa el helper e2e para leer los correos enviados | `apps/web/tests/e2e/helpers.ts:11` | no | sí |
| `CI` | — | En Playwright activa `forbidOnly`, `retries: 1` y el reporter `html` | `apps/web/playwright.config.ts:17-21` | no | sí |
| `VERIFY_SHOTS` | `/tmp/apx-scratch-7069aea9/th_a7a1a005350246ac/shots` | Carpeta donde el spec de verificación deja las capturas | `apps/web/tests/e2e/tmp-verify.spec.ts:4` | no | **no** |
| `TEST_SMTP_URL` | — (cae a `SMTP_URL`) | URL SMTP que usa el test de integración del sender; el test se saltea si no apunta a `localhost:1025` | `apps/api/src/infrastructure/email/smtp-email-sender.integration.test.ts:18` | sí | sí |

## Hallazgos

> Estos son hallazgos verificados, **no** correcciones: no se modificó ningún
> archivo de código.

### 1. `globalEnv` de `turbo.json` no declara seis variables que el API lee

`turbo.json` declara `globalEnv` con los literales `NODE_ENV`, `CI`,
`DATABASE_URL`, `TEST_DATABASE_URL`, `SMTP_*`, `TEST_SMTP_URL`, `MAILPIT_URL`,
`SESSION_COOKIE_SECURE`, `WEB_ORIGINS`, `EMAIL_DRAIN_*`,
`OTEL_EXPORTER_OTLP_ENDPOINT`, `E2E_BASE_URL` y `NUXT_PUBLIC_*`.

Faltan las que el API lee y usa: `SES_FROM_EMAIL`, `AWS_REGION`,
`SES_CONFIGURATION_SET`, `SES_EVENTS_TOPIC_ARN`,
`EMAIL_QUEUE_CONTENT_RETENTION_MS` y `EMAIL_QUEUE_ROW_RETENTION_MS`. Bajo
`envMode: "strict"` (turbo 2.x, `tools/workspace-consistency.test.ts:307`),
esas variables **no llegan al proceso hijo**: el API arranca sin adapter de
SES (cae al de consola o al de SMTP) y con las ventanas de retención por
defecto, aunque estén en el entorno.

El probe del repo lo detecta, y hoy **falla**:

```console
$ bun test tools/
(fail) turbo passes through the environment the code reads > every variable the API reads is declared in turbo.json
- []
+ [
+   "AWS_REGION",
+   "EMAIL_QUEUE_CONTENT_RETENTION_MS",
+   "EMAIL_QUEUE_ROW_RETENTION_MS",
+   "SES_CONFIGURATION_SET",
+   "SES_EVENTS_TOPIC_ARN",
+   "SES_FROM_EMAIL",
+ ]
 11 pass
 1 fail
```

El wildcard `EMAIL_DRAIN_*` cubre `EMAIL_DRAIN_LOOP_ENABLED` y
`EMAIL_DRAIN_INTERVAL_MS`, pero **no** las dos `EMAIL_QUEUE_*`: el prefijo es
otro.

### 2. `VITE_API_URL` tampoco está declarada, y el probe no lo cubre

`VITE_API_URL` se lee en `apps/web/app/shared/vendor/orpc/client.ts:656` y no
está en `globalEnv`. El probe `tools/workspace-consistency.test.ts` recorre
sólo `apps/api/src` y `apps/api/tasks`, así que no lo ve: la web siempre cae
al default `http://localhost:3000` cuando corre bajo turbo, y no hay forma
de que el cliente apunte a otra API sin cambiar el código.

### 3. Las variables SMTP discretas se leen pero no tienen efecto

`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `SMTP_SECURE` se leen
en `apps/api/src/http/composition-root.ts` y se pasan a
`createEmailSender`, pero el selector (`apps/api/src/infrastructure/email/create-email-sender.ts`)
sólo mira `SMTP_URL` y `SES_FROM_EMAIL`: el propio archivo las documenta como
"espacio futuro". Configurarlas hoy no cambia el transporte.

### 4. `VERIFY_SHOTS` no está declarada y su default es un path de scratch

`VERIFY_SHOTS` se lee en `apps/web/tests/e2e/tmp-verify.spec.ts:4` y no está
en `globalEnv`. Su default es un path absoluto de un scratch concreto
(`/tmp/apx-scratch-...`): sin la variable, ese spec escribe fuera del
workspace de tests.

## Open questions

- **Dueño del documento:** `TBD (owner: TBD)`.
- **¿Quién declara las variables faltantes?** El hueco de `globalEnv` (hallazgos
  1 y 2) se puede cerrar en `turbo.json`, pero el repo no dice si la decisión
  es "declarar todo" o "bajar el uso de variables discretas". Falta un owner.
- **¿Se regenera `.env.example` a partir de esta tabla?** La plantilla de la
  raíz no se leyó en esta verificación; si se regenera, tiene que incluir
  `SES_*`, `AWS_REGION`, `EMAIL_QUEUE_*` y `VITE_API_URL`.
- **¿Los secretos del adapter de SES?** `SES_FROM_EMAIL` no es un secreto,
  pero el adapter de SES usa el SDK de AWS: la tabla no documenta cómo se
  resuelven las credenciales (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` /
  roles de IAM), porque el código no las lee: las toma el SDK del entorno.
  Falta documentar el modelo de credenciales que se va a usar.
