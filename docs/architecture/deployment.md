---
title: Despliegue
owner: TBD
sources:
  - .github/workflows/ci.yml
  - docker-compose.yml
  - Makefile
  - README.md
  - turbo.json
  - apps/api/nitro.config.ts
  - apps/api/package.json
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/web/package.json
verified: 340e51f
status: current
---

# Despliegue

Este documento describe **lo que hoy es verificable en el repositorio**: el
entorno local con docker compose y los tres jobs de CI. El entorno
productivo **no está definido en el código**: no hay Dockerfile, ni
infraestructura como código, ni workflow de despliegue. Esa parte queda
explícitamente como `TBD (owner: TBD)` y sus preguntas están al final.

```mermaid
flowchart TB
    dev["Desarrollador"]
    subgraph local["Local — docker compose"]
        pg[("postgres:17-alpine<br/>:5432")]
        mailpit["mailpit v1.24<br/>:1025 / :8025"]
        api["apps/api<br/>nitro dev :3000"]
        web["apps/web<br/>nuxt dev :5175"]
    end
    subgraph ci["CI — .github/workflows/ci.yml"]
        verify["verify<br/>build + typecheck + lint + test"]
        integration["integration<br/>api + postgres + mailpit"]
        e2e["e2e<br/>web + api + postgres + mailpit"]
    end
    prod["Producción<br/>TBD (owner: TBD)"]
    dev -->|"make up / make dev"| local
    dev -->|"push o pull_request"| ci
```

## Entornos

| Entorno | URL | Dónde corre | Lo despliega | Datos |
|---|---|---|---|---|
| Local | API `http://localhost:3000`, web `http://localhost:5175` | La máquina del desarrollador | `make up` (compose) + `make dev` (turbo) | Base `crm_home` real de la máquina; los tests de integración usan una base aparte (`crm_home_test`) |
| CI — `verify` | — | Runner `ubuntu-latest` | `.github/workflows/ci.yml:jobs.verify` | Ninguno: build, typecheck, lint y tests unitarios |
| CI — `integration` | — | Runner `ubuntu-latest` con servicios `postgres:17-alpine` y `axllent/mailpit:v1.24` | `.github/workflows/ci.yml:jobs.integration` | Base `crm_home_test`, creada por el bootstrap de la suite; los tests borran tablas |
| CI — `e2e` | API `:3000`, web `:5175` | Runner `ubuntu-latest` con los mismos dos servicios | `.github/workflows/ci.yml:jobs.e2e` | Base `crm_home` efímera del runner; el correo se lee en Mailpit |
| Producción | TBD (owner: TBD) | TBD (owner: TBD) | TBD (owner: TBD) — no hay pipeline | TBD (owner: TBD) |

## Entorno local

`docker-compose.yml` define dos servicios:

- **postgres**: `postgres:17-alpine`, base `crm_home`, usuario y password
  `crm`/`crm`, puerto `5432:5432`, volumen `crm_pgdata`, healthcheck
  `pg_isready -U crm -d crm_home`.
- **mailpit**: `axllent/mailpit:v1.24` **pineado por digest**
  (`sha256:3ad9483ac2dea937ae402b95435ab12c3355d2373a1002a49491db0be536d8fa`),
  SMTP en `:1025` y UI en `:8025`, con `MP_SMTP_AUTH_ACCEPT_ANY` y
  `MP_SMTP_AUTH_ALLOW_INSECURE` (aceptables sólo para dev local).

Los targets del `Makefile` (`up`, `down`, `db-up`, `mail-up`, `db-migrate`)
usan `docker compose` por defecto y se pueden correr con Kiri
(`make kiri-up`) porque el target toma el runtime de la variable `COMPOSE`.

> Hallazgo: el compose local pinea mailpit por digest, pero los jobs
> `integration` y `e2e` de CI usan el tag suelto `axllent/mailpit:v1.24`, sin
> digest (`.github/workflows/ci.yml:jobs.integration.services.mailpit.image`).
> La imagen resuelta en CI no está fijada por contenido.

## CI

`.github/workflows/ci.yml` es el único workflow de verificación del producto
(el otro del repo, `openwiki-update.yml`, sólo regenera el wiki). Corre en
`push` y `pull_request` sobre `main` y `develop`, y en `workflow_dispatch`.
Sus permisos son mínimos (`contents: read`) y cancela la corrida anterior del
mismo ref.

| Job | Qué hace | Servicios |
|---|---|---|
| `verify` | `bun install --frozen-lockfile`; build de `@crm/email`, `@crm/contract`, `@crm/api` y `@crm/web`; typecheck, lint, tests unitarios, consistencia del workspace (`bun run test:workspace`) y typecheck del e2e | Ninguno |
| `integration` | Levanta la base de test desde `apps/api/.env.test.example` y corre `bun run test:db` (la suite de integración contra Postgres real); sube `apps/api/*.log` como artefacto si falla | `postgres:17-alpine`, `axllent/mailpit:v1.24` |
| `e2e` | Aplica las migraciones, levanta la API (`bun run dev`) y la web (`bun run dev`) con espera activa por `curl`, y corre `bunx playwright test` (Chromium); sube el reporte de Playwright y los logs de los dev servers si falla | `postgres:17-alpine`, `axllent/mailpit:v1.24` |

> Inferred: el `build` está dentro del job `verify` a propósito: una app que
> typecheckea pero no compila (nitro/nuxt) daría un pipeline verde que no
> prueba nada. Está escrito así en el propio workflow.

## Artefactos de build

| Artefacto | Comando | Salida | Notas |
|---|---|---|---|
| API | `bun run build` en `apps/api` (`nitro build`) | `apps/api/.output/server/index.mjs` (+ `package.json`, `node_modules`) | `preset: "bun"` (`apps/api/nitro.config.ts`); el `nitro.json` de la salida declara `"preset": "bun"` y `preview: bun run ./server/index.mjs` |
| Web | `bun run build` en `apps/web` (`nuxt build`) | `apps/web/.output/public` (assets bajo `_nuxt/`) y `apps/web/.output/server/index.mjs` | `ssr: false` (`apps/web/nuxt.config.ts`): el HTML no se renderiza en el servidor; el `nitro.json` de la salida declara `"preset": "node-server"` |
| `@crm/email` | `vite build` + `scripts/write-types.ts` | `packages/email/dist` | `dist/` está en `.gitignore`: `bun install` no lo construye, y sin él el typecheck de la API no resuelve `@crm/email` |
| `@crm/contract` | — | — | Se consume como TypeScript directo (`main: ./src/index.ts`); no tiene paso de build |

> Inferred: la salida de la API y de la web se usa hoy sólo para verificar
> que compilan: **no hay ningún paso que publique esos artefactos** ni un
> Dockerfile que los empaquete.

## Migraciones de base de datos

- Las migraciones viven en `apps/api/src/infrastructure/kysely/migrations/`
  (de `001_initial.ts` a `013_email_sending_max_attempts.ts`) y las aplica el
  migrador de Kysely con `FileMigrationProvider`
  (`apps/api/src/infrastructure/kysely/migrate.ts:migrate`).
- El comando es `bun apps/api/src/infrastructure/kysely/migrate.ts`
  (`make db-migrate`, que corre desde la raíz a propósito: bun lee el `.env`
  del directorio desde el que arranca el proceso).
- En CI, el job `e2e` las aplica con `bun run db:migrate` antes de levantar
  la API; el job `integration` las aplica el bootstrap de la suite.
- El orden documentado en el `README.md` es **migraciones primero, API
  después**: una escritura con el vocabulario nuevo que llegue antes de la
  migración es rechazada por la constraint vieja.

## Flujo de despliegue

1. (Local) `make up` levanta postgres y mailpit.
2. (Local) `make db-migrate` aplica las migraciones pendientes.
3. (Local) `make dev` levanta la API (`:3000`) y la web (`:5175`).
4. (CI) `push` o `pull_request` dispara `.github/workflows/ci.yml`: `verify`,
   `integration` y `e2e`.
5. (Producción) **no hay paso**: no existe workflow de despliegue, ni
   Dockerfile, ni terraform, ni script de release. `TBD (owner: TBD)`.

## Open questions

- ¿Dónde corre producción y quién lo despliega? Hace falta decidir el runtime
  (contenedor, serverless, PaaS) y escribir su definición.
- ¿Se va a agregar un Dockerfile para la API (`bun` sobre el preset nitro) y
  otro para servir el SPA? Hoy `nitro build` y `nuxt build` ya producen
  artefactos ejecutables, pero nadie los empaqueta.
- ¿Quién aplica las migraciones en producción y con qué mecanismo
  (`migrate.ts` a mano, un job previo al deploy, un `pre-deploy` hook)? El
  orden "migraciones antes que API" está documentado, pero no automatizado.
- ¿Qué estrategia de rollback se usa si una migración ya aplicada en
  producción rompe la API? Las migraciones de Kysely tienen `down`, pero el
  `README.md` advierte que `010b_type_modules_time` (el vocabulario cerrado de
  módulos de `types`) y `010c_task_type_nullable` (el `NOT NULL` de
  `task_type_id`) no son triviales de revertir.
- ¿Cuál es el RPO/RTO y el plan de backups de la base de producción?
- ¿Los secretos (URL de la base, credenciales SMTP/SES, `SESSION_COOKIE_SECURE`,
  `WEB_ORIGINS`) se gestionan con un secret manager? Hoy sólo existen como
  variables de entorno declaradas en `turbo.json:globalEnv`.
- ¿Se quiere el mismo pinning por digest de mailpit (y de postgres) en los
  servicios de CI que en el compose local?
