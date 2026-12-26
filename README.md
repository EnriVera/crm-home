# CRM-HOME

App web multi-user para freelancers: tareas + time-tracking + finanzas sobre un
único modelo de datos. Fuente de verdad del producto: `docs/PRD-v2.md`.

## Requisitos

- bun (pin exacto en `packageManager` del `package.json` raíz)
- Docker + docker compose (para PostgreSQL de desarrollo), o
  [Kiri](https://github.com/libracoder/kiri) — habla el mismo lenguaje y tiene
  sus propios targets (`make kiri-up` / `make kiri-down`)

## Arranque rápido

```bash
bun install          # resuelve el workspace completo con bun.lock commitado
cp .env.example .env # opcional: sin .env la telemetría es no-op
make up              # postgres + mailpit (infra que ambos necesitan)
make db-migrate      # aplica las migraciones a crm_home (idempotente)
make dev             # api (3000) + web (5175), salida etiquetada por paquete
```

Las variables de entorno que el código lee se declaran en `globalEnv` de
`turbo.json`. No es decoración: turbo 2.x corre en `envMode: "strict"` y el
proceso hijo **solo** recibe lo declarado ahí, así que una variable que falte en
esa lista no llega al API aunque esté en el entorno — el síntoma es `/health` en
verde y todo `/rpc` respondiendo `503 Database not configured`. Hay un test que
lo verifica (`tools/workspace-consistency.test.ts`).

`make db-migrate` corre desde la raíz a propósito: bun lee el `.env` del
directorio donde arranca el proceso, así que `cd apps/api && bun run db:migrate`
y `bun --filter '@crm/api' db:migrate` fallan los dos con `DATABASE_URL is
required`. Para apuntar a otra base, la URL va explícita:
`DATABASE_URL=… bun run db:migrate` desde `apps/api`.

### Backend + SPA de Nuxt

Hacen falta los dos procesos a la vez: el API en `:3000` y el SPA de
`apps/web` en `:5175`. `make dev` es
`turbo run dev --filter=@crm/api --filter=@crm/web` con un preflight que libera
los puertos: ambos servidores quedan en la misma terminal, con la salida de
cada uno prefijada (`@crm/api:dev:` / `@crm/web:dev:`). Ctrl-C los baja juntos.

## Estructura del monorepo

- `apps/api` (`@crm/api`) — nitro + h3 + orpc + kysely, clean architecture
  (ports & adapters auditable por path).
- `apps/web` (`@crm/web`) — frontend Nuxt 4 + Vue 3.5 + tailwind v4 + i18n `es`,
  con regla de wrappers (`app/shared/vendor/`).
- `packages/contract` (`@crm/contract`) — schemas zod compartidos api↔web;
  fuente única de cada entidad, request y response.
- `packages/email` (`@crm/email`) — render y envío de los mails transaccionales.
- `packages/tsconfig` (`@crm/tsconfig`) — bases `base`, `server` y `web`.

## Scripts raíz

| Script | Qué hace |
| --- | --- |
| `bun run dev` | `turbo run dev` |
| `bun run build` | `turbo run build` |
| `bun run test` | `turbo run test` |
| `bun run lint` | `turbo run lint` |
| `bun run typecheck` | `turbo run typecheck` |

## Targets del Makefile

| Target | Qué hace |
| --- | --- |
| `make dev` | api (`:3000`) + web (`:5175`) a la vez |
| `make build` / `make test` | igual que `bun run build` / `bun run test` |
| `make up` / `make down` | postgres + mailpit |
| `make db-up` / `make mail-up` | solo postgres / solo mailpit |
| `make db-migrate` | aplica las migraciones pendientes a `crm_home` |
| `make kiri-up` / `make kiri-down` | lo mismo, con Kiri en lugar de Docker |

Los targets de infra no saben qué runtime los corre: toman el comando de la
variable `COMPOSE` (`docker compose` por defecto), y los `kiri-*` reinvocan esos
mismos targets con `COMPOSE="kiri compose"`. Para un target suelto alcanza con
`make COMPOSE="kiri compose" db-up`. `make kiri-dev` existe por simetría: los dev
servers son procesos locales y no dependen del runtime.

## Orden de despliegue

**Las migraciones van antes que el API.** La migración `010b_type_modules_time`
cambia el set cerrado de módulos de `types` (el módulo del timer pasa de
`schedules` a `time`) y la `010c_task_type_nullable` saca el `NOT NULL` de
`task_type_id`. El API ya acepta el vocabulario nuevo, así que una escritura
que llegue entre el despliegue del API y el de la migración es rechazada por la
constraint vieja: el usuario ve un error en vez de su tarea guardada.

El orden que funciona:

```bash
make db-migrate   # primero: las migraciones
make dev          # después: el API que habla el vocabulario nuevo
```

Dos ventanas del esquema que conviene conocer: fuera del migrador de kysely
—que envuelve cada migración en una transacción— hay un instante entre soltar
la constraint y volver a ponerla, y un insert concurrente de `{schedules}` ahí
haría fallar el `ADD CONSTRAINT` y dejaría la tabla sin constraint. Solo se
llega a eso aplicando la migración a mano.

## Tests de integración y base de datos de test

Los tests de integración de la API (`*.integration.test.ts`) corren contra una
base de datos REAL y **borran tablas** al terminar. Por eso nunca pueden
apuntar a la base de desarrollo (`crm_home`): si lo hicieran, vaciarían los
datos del dueño.

Setup en una máquina nueva (desde `apps/api`):

```bash
cp .env.test.example .env.test   # URL de la base de test (sin secretos reales)
make up                          # postgres + mailpit
bun run test:db:setup            # crea crm_home_test y aplica las migraciones
bun run test:db                  # corre la suite con .env.test
```

`test:db:setup` es idempotente. También podés crearla a mano:

```bash
docker compose exec -T postgres psql -U crm -d postgres \
  -c 'CREATE DATABASE crm_home_test;'
DATABASE_URL=postgres://crm:crm@localhost:5432/crm_home_test bun run db:migrate
```

### Guardarraíl

`apps/api/src/infrastructure/kysely/test-db.ts` es la única puerta de entrada a
la base de test:

- exige que `TEST_DATABASE_URL` esté seteada — si falta, los tests de
  integración **fallan** en vez de saltearse en silencio (un skip esconde bugs:
  el de `auth.logout` estuvo dormido hasta que se arregló);
- exige que el nombre de la base termine en `_test` y que no sea `crm_home`;
- verifica con `current_database()` que la conexión real es la de test;
- aplica las migraciones pendientes antes de cada suite y repara el esquema si
  un test dropea tablas y deja el ledger inconsistente;
- `test-cleanup.ts` vuelve a verificar la base antes de borrar: si la URL
  apunta a la de desarrollo, aborta sin borrar nada.

### Variables de entorno

| Variable | Para qué | Valor de ejemplo |
| --- | --- | --- |
| `TEST_DATABASE_URL` | Base que usan los tests de integración | `postgres://crm:crm@localhost:5432/crm_home_test` |
| `DATABASE_URL` (en `.env.test`) | Se deja **vacía**: durante los tests se apunta a la base de test en runtime | (vacío) |

`apps/api/.env.test` está gitignored (`.gitignore:26`); la plantilla versionada
es `apps/api/.env.test.example`.

## Fallback sin turbo (`bun --filter`)

Si turbo falla con `bun.lock` (formato texto v2), los mismos scripts se ejecutan
directamente con bun, filtrando por paquete.

**Ojo con el orden de los flags:** en bun 1.4.0 el filtro va con `run` adelante
(`bun run --filter '<pkg>' <script>`) o con `=` (`bun --filter='<pkg>' run
<script>`). La forma `bun --filter '<pkg>' run <script>` **no** matchea ningún
paquete y falla con `No workspace packages matched the filter`.

```bash
# tests de un paquete concreto
bun run --filter '@crm/api' test

# build de todas las apps
bun run --filter './apps/*' build

# typecheck de todo el workspace
bun run --filter '@crm/api' typecheck && bun run --filter '@crm/web' typecheck

# o directamente en el directorio del paquete
cd apps/api && bun run test
```

Los smoke tests también pueden ejecutarse desde la raíz con `bun test` (bun
descubre los tests del workspace recursivamente). Ojo: desde la raíz, bun lee
el `.env` de la raíz (no el `.env.test` de `apps/api`), así que para los tests
de integración usá `bun run --filter '@crm/api' test` desde `apps/api` o
`bun run test:db`.
