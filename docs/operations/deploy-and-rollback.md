---
title: Deploy y rollback
owner: TBD
sources:
  - .github/workflows/ci.yml
  - .github/workflows/openwiki-update.yml
  - docker-compose.yml
  - Makefile
  - package.json
  - turbo.json
  - apps/api/nitro.config.ts
  - apps/api/package.json
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts
  - apps/api/src/infrastructure/kysely/migrations/010c_task_type_nullable.ts
  - apps/web/nuxt.config.ts
  - apps/web/package.json
  - README.md
verified: 340e51f
status: current
---

# Deploy y rollback

## Estado actual: no hay deploy

Este repositorio **no tiene pipeline de deploy**, ni imagen de contenedor, ni
infraestructura como código. Eso es lo que hay, y conviene decirlo claro antes
de documentar un procedimiento que no existe:

| Pieza | Estado | Evidencia |
|---|---|---|
| Workflow de deploy | No existe | `.github/workflows/` tiene sólo `ci.yml` y `openwiki-update.yml`. El segundo regenera el wiki y abre un PR (`peter-evans/create-pull-request`), no despliega la app |
| `Dockerfile` | No existe | Búsqueda sobre la raíz (excluyendo `node_modules`, `.git`): ningún `Dockerfile*` |
| IaC (Terraform, Pulumi, CDK, Nix) | No existe | Ningún `*.tf`, `*.nix` en la raíz |
| Configuración de hosting (Fly, Vercel, Render) | No existe | Ningún `fly.toml`, `vercel.json`, `render.yaml`, `Procfile` |
| Compose | Sólo de desarrollo | `docker-compose.yml`: `postgres:17-alpine` + Mailpit para el dev local |
| CD / releases | No existe | `ci.yml` declara `permissions: contents: read` y su propio comentario: "El CI sólo lee el repo: no publica releases, no abre PRs" |

Lo que hay es **verificación continua**: tres jobs que compilan, typechequean,
lintan y corren las suites. El procedimiento de deploy y el de rollback
quedan como `TBD (owner: TBD)` más abajo, con las preguntas abiertas que hay
que responder antes de poder escribirlos.

## Lo que sí existe: CI

`.github/workflows/ci.yml` corre en `push` y `pull_request` contra `main` y
`develop`, y con `workflow_dispatch`. Cancela la corrida anterior del mismo
ref (`concurrency` con `cancel-in-progress: true`).

```mermaid
flowchart TD
    ci["CI (.github/workflows/ci.yml)"]
    ci --> v["job verify<br/>build + typecheck + lint + unitarios"]
    ci --> i["job integration<br/>API contra Postgres real"]
    ci --> e["job e2e<br/>login contra la app real"]
    v --> g["gate: los tres jobs tienen que estar verdes"]
    i --> g
    e --> g
```

| Job | Qué hace | Comandos |
|---|---|---|
| `verify` (timeout 20 min) | Instala bun 1.4.0 y Node 22, compila los cuatro paquetes vivos, typechequea, lintea y corre los unitarios (los de la API sin base, con `--path-ignore-patterns="**/*.integration.test.ts"`), más el probe de consistencia del workspace y el typecheck del e2e | `bun install --frozen-lockfile` → `bun run build --filter=@crm/email --filter=@crm/contract --filter=@crm/api --filter=@crm/web` → `bun run typecheck --filter=…` → `bun run lint --filter=…` → `bun run test --filter=@crm/contract --filter=@crm/email --filter=@crm/web` → `bun run test:workspace` → `bun test --path-ignore-patterns="**/*.integration.test.ts"` (en `apps/api`) → `bun run typecheck:e2e` (en `apps/web`) |
| `integration` (timeout 20 min) | Levanta `postgres:17-alpine` y Mailpit como servicios, copia `apps/api/.env.test.example` a `apps/api/.env.test` y corre la suite de integración de la API contra `crm_home_test` | `cp apps/api/.env.test.example apps/api/.env.test` → `bun run test:db` (en `apps/api`). Sube `apps/api/*.log` y `/tmp/api-dev.log` como artefacto si falla |
| `e2e` (timeout 25 min) | Levanta Postgres y Mailpit, aplica las migraciones, arranca la API (`:3000`) y el Nuxt (`:5175`) con health check por `curl`, y corre el smoke de Playwright (un worker, proyecto chromium) | `bun run db:migrate` (en `apps/api`) → `bun run dev` (en `apps/api` y en `apps/web`) → `bunx playwright test` (en `apps/web`). Sube `playwright-report`, `test-results` y los logs de los dev servers si falla |

> Nota: el job `verify` es también la **puerta de compilación**: su propio
> comentario dice que "una app que typecheckea pero no BUILDA (nitro/nuxt) es
> un pipeline verde que no prueba nada".

## Artefactos de build

| Componente | Comando | Preset / modo | Salida |
|---|---|---|---|
| API | `bun run build` en `apps/api` → `nitro build` | nitro 3, `preset: "bun"`, handler único `/**` → `apps/api/src/http/composition-root.ts` (`apps/api/nitro.config.ts`) | `.output/` (turbo lo declara como output de `build`) |
| Web | `bun run build` en `apps/web` → `nuxt build` | SPA (`ssr: false` en `apps/web/nuxt.config.ts`) | `.output/` |
| Paquetes | `bun run build` en `packages/email` → `vite build` + `scripts/write-types.ts` | TypeScript a `dist/` | `dist/` (gitignored: `bun install` no lo construye, por eso el CI lo compila antes de testear) |
| Contrato | — | `@crm/contract` **no** tiene script `build`: se consume como código fuente (`main: ./src/index.ts` en su `package.json`). El `bun run build --filter=@crm/contract` del CI no produce artefacto | — |

## Migraciones

- El runner es `apps/api/src/infrastructure/kysely/migrate.ts`: lee
  `DATABASE_URL` del entorno y llama `migrator.migrateToLatest()` (kysely con
  `FileMigrationProvider`). Es **idempotente** y **sólo hacia adelante**.
- Cada archivo de `apps/api/src/infrastructure/kysely/migrations/` exporta
  `up` **y** `down`. El `down` es **destructivo**: `001_initial.ts` dropea todas
  las tablas del change, `012_email_sending_queue.ts` dropea las columnas que
  agregó, `013_email_sending_max_attempts.ts` dropea `emse_max_attempts`.
- **Ningún comando del repo ejecuta un `down`.** `migrateDown` no aparece en
  ningún archivo; los `down` sólo se invocan desde tests de integración, dentro
  de una transacción (`apps/api/src/infrastructure/kysely/002_tasks.integration.test.ts`,
  `migration-010b-type-modules-time.integration.test.ts`, etc.). Es decir: el
  `down` existe como código, pero **no hay un rollback de esquema operacionalizado**.

### Orden de despliegue

El orden que funciona es **migraciones primero, API después** (`README.md`):
la migración `010b_type_modules_time.ts` cambia el set cerrado de módulos de
`types` (el módulo del timer pasa de `schedules` a `time`) y la
`010c_task_type_nullable.ts` saca el `NOT NULL` de `task_type_id`. Una
escritura que llegue entre el despliegue del API y el de la migración es
rechazada por la constraint vieja y el usuario ve un error en vez de su tarea
guardada.

```mermaid
sequenceDiagram
    participant op as Operador
    participant db as Postgres
    participant api as API
    op->>db: bun apps/api/src/infrastructure/kysely/migrate.ts
    db-->>op: migraciones aplicadas (migrateToLatest)
    op->>api: despliegue del API (vocabulario nuevo)
    api->>db: escrituras con el esquema nuevo
```

## Deploy

**`TBD (owner: TBD)`.** No hay nada en el repo que ejecutar: sin Dockerfile, sin
IaC y sin workflow de publicación, el "deploy" de hoy es una persona que
corre `make build` y copia `.output/` a algún lado.

No se puede escribir el procedimiento hasta que se decida dónde corre la app
y quién la despliega (ver Open questions).

## Verificación post-deploy

**`TBD (owner: TBD)`.** Lo que el repo sí permite afirmar:

- `GET /health` tiene que responder `200` con `{"status":"ok","timestamp":…}`.
  **No prueba que la base esté disponible**: `StaticHealthRepository.check()`
  responde sin tocar Postgres (`apps/api/src/infrastructure/health/static-health-repository.ts`).
- La prueba real es una llamada de negocio: un `POST /rpc/<namespace>/<procedure>`
  sin sesión responde `401 UNAUTHORIZED` (o sea, el router de oRPC está vivo y
  la base responde).
- El log de arranque del API dice qué adapter de email está activo
  (`[email-drain] sweeper started (interval=…ms, sender=…)`).

## Rollback

**`TBD (owner: TBD)`.** Restricciones que el código impone:

1. **No hay rollback de esquema.** El único runner es `migrateToLatest()`. Los
   `down` existen pero son destructivos (dropean tablas y columnas) y ningún
   comando los invoca: aplicarlos "a mano" perdería datos.
2. **El orden importa.** Si se despliega el API nuevo y después se rompe la
   base, volver el API atrás no alcanza si la migración `010b`/`010c` ya
   corrió: el API viejo habla el vocabulario viejo (`schedules`) que la
   constraint nueva ya no acepta.
3. **El API no tiene estado propio** (la cola de emails vive en Postgres), así
   que un rollback del API no necesita migraciones inversas: alcanza con
   volver a la versión anterior, siempre que la base esté en una versión que
   esa versión entienda.

## Open questions

- **Dueño del documento:** `TBD (owner: TBD)`.
- **¿Dónde corre la app?** No hay Dockerfile ni IaC: falta decidir el runtime
  (contenedor propio, Fly, Railway, VPS, serverless) y eso define todo el
  procedimiento.
- **¿Quién despliega y con qué credenciales?** El CI tiene `permissions:
  contents: read`; hace falta un canal de publicación y alguien responsable
  de aprobarlo.
- **¿Se publica una imagen o un artefacto?** Si es imagen, hay que escribir el
  `Dockerfile` (base bun, preset nitro `bun`) y decidir si el compose de
  desarrollo sirve de base.
- **¿Qué pasa con las migraciones en el deploy?** ¿Las corre el pipeline antes
  de levantar el API (el orden del README) o un paso manual? Y con `down`
  destructivo, ¿el rollback de esquema se permite alguna vez o se declara
  explícitamente que no hay?
- **¿Entornos y secretos por entorno?** `WEB_ORIGINS`, `SESSION_COOKIE_SECURE`,
  `SMTP_URL`, `SES_FROM_EMAIL` y `AWS_REGION` cambian por entorno; falta
  saber dónde se guardan (ver también los "Hallazgos" de [config.md](./config.md)
  sobre `globalEnv` de `turbo.json`).
- **¿Ambientes y datos?** No hay base de datos de producción declarada en el
  repo: falta el nombre, el dueño y la política de backups.
