---
title: Arranque local
owner: TBD
sources:
  - README.md
  - Makefile
  - package.json
  - turbo.json
  - docker-compose.yml
  - tools/free-dev-ports.sh
  - tools/workspace-consistency.test.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/health/static-health-repository.ts
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/api/src/infrastructure/kysely/test-db.ts
  - apps/api/package.json
verified: 340e51f
status: current
---

# Arranque local

Objetivo: desde un clon recién bajado hasta la app funcionando en menos de
quince minutos, sin pasos manuales que dependan de la máquina.

La app son dos procesos: el API (nitro, `:3000`) y el SPA de Nuxt
(`:5175`). Los dos necesitan la misma infraestructura: Postgres y un SMTP
local.

```mermaid
flowchart TD
    clone["Clone + bun install"] --> env["cp .env.example .env (opcional)"]
    env --> up["make up (postgres + mailpit; espera a que postgres esté healthy)"]
    up --> migrate["make db-migrate (desde la raíz)"]
    migrate --> dev["make dev (api :3000 + web :5175)"]
    dev --> health["GET /health responde 200"]
    dev --> webui["http://localhost:5175 carga el SPA"]
```

## Requisitos

| Requisito | Versión / detalle | Fuente |
|---|---|---|
| bun | `1.4.0` (pin exacto en `packageManager`) | `package.json` |
| Docker + docker compose | o [Kiri](https://github.com/libracoder/kiri), que habla el mismo lenguaje | `docker-compose.yml`, `Makefile` |
| Node | `22` — lo instala el CI; en local los scripts corren con bun y nitro/nuxt lo usan por debajo | `.github/workflows/ci.yml` (env `NODE_VERSION`) |
| Puertos libres | `3000` (API) y `5175` (web) | `Makefile` (target `dev`), `tools/free-dev-ports.sh` |

## Pasos

```bash
bun install          # resuelve el workspace completo con bun.lock commitado
cp .env.example .env # opcional: sin .env la telemetría es no-op
make up              # postgres + mailpit (espera a que postgres esté healthy)
make db-migrate      # aplica las migraciones pendientes a crm_home (idempotente)
make dev             # api (3000) + web (5175), salida etiquetada por paquete
```

`make dev` deja los dos servidores en la misma terminal con la salida de cada
uno prefijada (`@crm/api:dev:` / `@crm/web:dev:`). Ctrl-C los baja juntos.
Antes de arrancar libera los puertos: `make dev` llama a
`tools/free-dev-ports.sh 3000 5175`, que termina solo los dev servers de este
repo y avisa (sin matar) si el puerto lo tiene otro proceso.

## Verificar

```bash
# 1. el API responde y dice que está vivo
curl -fsS http://localhost:3000/health
# {"status":"ok","timestamp":"2026-01-01T00:00:00.000Z"}

# 2. el SPA carga
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:5175/   # 200

# 3. el SMTP local recibió los correos del smoke
open http://localhost:8025
```

`GET /health` no toca la base: responde 200 aunque Postgres esté caído
(`apps/api/src/infrastructure/health/static-health-repository.ts:check`). Por
eso un `/health` en verde NO prueba que el API pueda servir tráfico: la
prueba real es un `POST /rpc/<namespace>/<procedure>`.

## Las dos trampas

### 1. `turbo` corre en `envMode: "strict"`: una variable no declarada no llega al API

`turbo.json` declara en `globalEnv` las variables que el proceso hijo recibe.
Turbo 2.x corre en modo estricto: **el proceso hijo solo recibe lo declarado
ahí**, aunque la variable esté en el entorno del padre. Está escrito en el
propio probe del repo (`tools/workspace-consistency.test.ts:307`, "turbo 2.x
runs tasks in `envMode: \"strict\"`").

El síntoma es exactamente este, y es engañoso:

- `GET /health` responde 200 (no consulta la base).
- todos los `/rpc` responden `503` con `{"error":"Database not configured"}`,
  que es la rama que monta `apps/api/src/http/composition-root.ts` cuando
  `DATABASE_URL` y `TEST_DATABASE_URL` vienen vacíos.

La mitad que falta es el `.env`: bun carga el `.env` cuando ejecuta un
script, pero no cuando corre `bunx turbo`. Por eso el target `dev` del
`Makefile` hace `set -a; [ -f .env ] && . ./.env; set +a` antes de invocar
turbo. Hacen falta las dos cosas: la variable en `globalEnv` **y** el `.env`
cargado en el proceso que lanza turbo.

Cómo comprobarlo:

```bash
# el probe lee el código y el turbo.json y falla si falta una declaración
bun run test:workspace
```

> Nota: a la fecha de este documento ese probe **falla** (ver "Hallazgos" en
> [config.md](./config.md)): hay variables que el código lee y que
> `globalEnv` no declara.

### 2. `make db-migrate` se corre desde la raíz

bun lee el `.env` del directorio donde arranca el proceso. El `.env` está en
la raíz del repo, así que el migrador tiene que correr desde ahí: el target
`db-migrate` del `Makefile` ejecuta `bun apps/api/src/infrastructure/kysely/migrate.ts`
con cwd en la raíz.

Por eso estas dos formas **fallan** con `DATABASE_URL is required`
(`apps/api/src/infrastructure/kysely/migrate.ts:6`):

```bash
cd apps/api && bun run db:migrate        # cwd = apps/api, sin .env
bun --filter '@crm/api' db:migrate       # mismo problema de cwd
```

Para apuntar a otra base, la URL va explícita:

```bash
DATABASE_URL=… bun run db:migrate   # desde apps/api
```

## Targets del Makefile

| Target | Qué hace |
|---|---|
| `make up` / `make down` | Levanta / detiene postgres + mailpit; `up` espera a que postgres responda `pg_isready` (la readiness de Mailpit la da el healthcheck del compose) |
| `make db-up` / `make db-down` | Solo postgres (o su parada) |
| `make mail-up` / `make mail-down` | Solo mailpit (SMTP `:1025`, UI `:8025`) |
| `make db-migrate` | Aplica las migraciones pendientes a `crm_home` (idempotente) |
| `make dev` | API (`:3000`) + SPA (`:5175`) a la vez, con preflight de puertos |
| `make build` / `make test` | `turbo run build` / `turbo run test` |
| `make kiri-up` / `make kiri-down` | Lo mismo que `up`/`down`, con Kiri en lugar de Docker |
| `make kiri-dev` | Igual que `dev`: los dev servers son procesos locales y no dependen del runtime |
| `make help` | Lista los targets |

Los targets de infra toman el comando de la variable `COMPOSE`
(`docker compose` por defecto); los `kiri-*` reinvocan esos mismos targets con
`COMPOSE="kiri compose"`. Para un target suelto alcanza con
`make COMPOSE="kiri compose" db-up`.

## Base de datos de test

Los tests de integración (`*.integration.test.ts`) corren contra una base
**real** y **borran tablas** al terminar, así que nunca pueden apuntar a
`crm_home`. El guardarraíl está en
`apps/api/src/infrastructure/kysely/test-db.ts`: exige `TEST_DATABASE_URL`, que
el nombre termine en `_test`, que no sea `crm_home` y que `current_database()`
confirme que la conexión real es la de test. Si falta `TEST_DATABASE_URL` los
tests **fallan** en vez de saltearse en silencio.

```bash
cd apps/api
cp .env.test.example .env.test   # plantilla versionada, sin secretos reales
make up                          # desde la raíz: postgres + mailpit
bun run test:db:setup            # crea crm_home_test y aplica las migraciones
bun run test:db                  # corre la suite con .env.test
```

`test:db:setup` es idempotente. A mano:

```bash
docker compose exec -T postgres psql -U crm -d postgres \
  -c 'CREATE DATABASE crm_home_test;'
DATABASE_URL=postgres://crm:crm@localhost:5432/crm_home_test bun run db:migrate
```

## Fallback sin turbo

Si turbo falla con `bun.lock` (formato texto v2), los mismos scripts se
ejecutan directamente con bun. **Ojo con el orden de los flags:** en bun
1.4.0 el filtro va con `run` adelante (`bun run --filter '<pkg>' <script>`) o
con `=` (`bun --filter='<pkg>' run <script>`). La forma
`bun --filter '<pkg>' run <script>` no matchea ningún paquete y falla con
`No workspace packages matched the filter`.

```bash
bun run --filter '@crm/api' test
bun run --filter './apps/*' build
```

## Problemas comunes

| Síntoma | Causa | Arreglo |
|---|---|---|
| `/health` en verde y todos los `/rpc` en `503 Database not configured` | La variable no llega al proceso hijo de turbo (trampa 1) | Declarala en `globalEnv` de `turbo.json` y verificá que el `.env` de la raíz exista; `make dev` lo carga explícitamente |
| `DATABASE_URL is required` al migrar | El comando corrió con cwd fuera de la raíz (trampa 2) | `make db-migrate` desde la raíz |
| `EADDRINUSE` en `:3000` o `:5175` | Quedó un dev server vivo de una sesión anterior | `tools/free-dev-ports.sh 3000 5175` (lo hace `make dev`); si el puerto lo tiene otro proceso, el script avisa y no lo mata |
| Nuxt abre el prompt "Take over port 5175?" y todo cuelga | El prompt interactivo bloquea a turbo en un contexto no interactivo | Liberar el puerto antes de `make dev` |
| `No workspace packages matched the filter` | Orden de los flags de bun | `bun run --filter '<pkg>' <script>` o `bun --filter='<pkg>' run <script>` |
| Los tests de integración fallan con `TEST_DATABASE_URL no está seteada` | Falta la base de test (el fallo es intencional: un skip esconde bugs) | `cp .env.test.example .env.test` + `bun run test:db:setup` |
| `make up` dice "postgres listo" pero el API no conecta | La URL no coincide con la base que crea el compose (`crm_home`, usuario `crm`) | Revisá `DATABASE_URL` contra `docker-compose.yml` |

## Open questions

- **Dueño del documento:** `TBD (owner: TBD)`. Nadie responde todavía por
  este runbook.
- **Izquierda de la creación del `.env`:** el README dice que `.env` es
  opcional ("sin `.env` la telemetría es no-op"), pero el `.env` de la raíz
  es además el que aporta `DATABASE_URL` al `make dev`. Falta decidir si
  `make up`/`make dev` deben fallar con un mensaje claro cuando falta
  `DATABASE_URL` en vez de arrancar un API que responde `503` en todo `/rpc`.
- **Versión de Node para desarrollo local:** el CI instala Node 22, pero el
  README solo pide bun. Falta declarar si el desarrollo local también
  necesita Node instalado.
