---
title: Runbook — Postgres caído o sin URL
owner: TBD
sources:
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/health/static-health-repository.ts
  - apps/api/src/application/health/get-health.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/api/src/http/error-mapping.ts
  - Makefile
  - docker-compose.yml
  - turbo.json
  - tools/free-dev-ports.sh
  - README.md
verified: 340e51f
status: current
---

# Postgres caído (o sin URL)

**Síntomas:** el API responde, `/health` está en verde, y todo lo que va por
`/rpc` falla.

**Impacto:** la app no sirve datos. Depende de qué falla, el síntoma es
distinto y la causa también:

| Respuesta | Causa | Postgres |
|---|---|---|
| `503` con `{"error":"Database not configured"}` | El proceso del API no tiene `DATABASE_URL` ni `TEST_DATABASE_URL` | Irrelevante: ni se intentó conectar |
| `500` con `{"defined":true,"code":"INTERNAL_SERVER_ERROR",…}` y en el log del servidor `connect ECONNREFUSED` / `ECONNREFUSED 127.0.0.1:5432` | El API tiene la URL pero no puede abrir conexión | Caído o inaccesible |

## Por qué `/health` no dice nada

`GET /health` lo resuelve `GetHealth` (`apps/api/src/application/health/get-health.ts`)
contra `StaticHealthRepository`, que responde `ok` **sin tocar la base**
(`apps/api/src/infrastructure/health/static-health-repository.ts`). Por diseño,
`/health` tiene que seguir en 200 aunque Postgres no esté levantado. Un
`/health` verde **no** descarta ninguno de los dos fallos de esta tabla.

## Check

1. **¿Cuál de los dos fallos es?** Reproducir una llamada de negocio y mirar
   el cuerpo de la respuesta:

   ```bash
   curl -sS -i http://localhost:3000/rpc/auth/session
   ```

   - Cuerpo `{"error":"Database not configured"}` → falta la URL (paso 3).
   - Cuerpo con `"code":"INTERNAL_SERVER_ERROR"` → el API intentó conectar y
     falló (paso 2).

   Ojo: sin cookie de sesión, `auth/session` responde `401 UNAUTHORIZED` **sin
   tocar la base** (`apps/api/src/http/router.ts`, `resolveUserIdFromSession`):
   un 401 tampoco prueba que Postgres esté vivo.

2. **¿Está Postgres arriba?**

   ```bash
   docker compose ps                    # o `make db-up` / `make up`
   docker compose exec -T postgres pg_isready -U crm -d crm_home
   ```

   El `make up` y el `make db-up` esperan a que `pg_isready` responda antes de
   terminar, así que un `make up` que terminó bien y un Postgres que después
   se cayó son dos situaciones distintas.

3. **¿El proceso del API tiene la URL?**

   ```bash
   # ¿está en el .env de la raíz?
   grep -c '^DATABASE_URL=' .env

   # ¿está declarada en globalEnv de turbo.json?
   grep -n 'DATABASE_URL' turbo.json
   ```

   Las dos cosas hacen falta: turbo 2.x corre en `envMode: "strict"` y sólo
   pasa al proceso hijo lo declarado en `globalEnv`
   (`tools/workspace-consistency.test.ts:307`); y bun carga el `.env` cuando
   ejecuta un script pero no cuando corre `bunx turbo`, por eso el target
   `dev` del `Makefile` hace `set -a; . ./.env; set +a` antes de invocar turbo.

   Si la API corre **sin** turbo (por ejemplo `bun run dev` dentro de
   `apps/api`), entonces el `.env` que cuenta es el del directorio de trabajo
   del proceso.

4. **¿El esquema sigue en pie?** Si Postgres se levantó de cero (contenedor
   nuevo, volumen nuevo), la base existe pero sin tablas:

   ```bash
   docker compose exec -T postgres psql -U crm -d crm_home \
     -c '\dt' | head
   ```

   Si no aparecen las tablas, hay que aplicar las migraciones (desde la raíz
   del repo, ver el runbook de arranque local).

5. **Logs del API:** el error real queda en el log del servidor, no en la
   respuesta: `apps/api/src/http/error-mapping.ts` responde
   `INTERNAL_SERVER_ERROR` con un mensaje genérico y escribe el error
   crudo con `console.error("[http] unexpected error:", error)`.

## Fix

1. **Postgres caído o inaccesible** (el más común):

   ```bash
   make db-up     # levanta solo postgres y espera a que esté healthy
   # o, si también hace falta el SMTP para probar el login:
   make up
   ```

   `make db-up` es idempotente: si el contenedor ya estaba sano, no hace nada.

   > Inferred: el pool de `pg` se crea con `new Pool({ connectionString: url })`
   > (`apps/api/src/infrastructure/kysely/database.ts`) y abre conexiones por
   > demanda, así que el API suele recuperar solo en la siguiente consulta
   > cuando Postgres vuelve. Si no recupera, reiniciar el dev server
   > (`make dev`) es la opción segura.

2. **Base sin esquema** (volumen nuevo o borrado):

   ```bash
   # desde la raíz del repo: bun lee el .env del cwd
   make db-migrate
   ```

   `make db-migrate` corre `bun apps/api/src/infrastructure/kysely/migrate.ts`
   desde la raíz a propósito, porque bun lee el `.env` del directorio donde
   arranca el proceso (`apps/api/src/infrastructure/kysely/migrate.ts:6`).

   `make down` (que corre `docker compose down`) **no** borra el volumen
   `crm_pgdata`; un `docker compose down -v` sí lo borra y deja la base vacía.

3. **Falta la URL en el proceso del API** (el `503`):

   ```bash
   # el .env de la raíz
   cp .env.example .env
   # y Restart del dev server para que turbo lo vuelva a leer
   make dev
   ```

   Si la variable existe pero no está declarada en `globalEnv` de
   `turbo.json`, no llega al proceso hijo: hay que declararla (ver los
   "Hallazgos" de [config.md](../config.md)).

4. **Puerto tomado:** `make dev` corre `tools/free-dev-ports.sh 3000 5175`
   antes de arrancar, que termina sólo los dev servers de este repo y avisa
   (sin matar) si el puerto lo tiene otro proceso.

## Verificar que se arregló

```bash
# 1. el health sigue en verde (no prueba nada de la base)
curl -fsS http://localhost:3000/health

# 2. una llamada que sí pega a la base: pedir un código de acceso
curl -sS -i -X POST http://localhost:3000/rpc/auth/requestOtp \
  -H 'content-type: application/json' \
  -d '{"json":{"email":"smoke@example.com"}}'
```

El `requestOtp` escribe en `login` y encola el email: si responde `200` (o
`429 RATE_LIMITED` si se pidió demasiados códigos en la hora), la base está
sirviendo. El `429` también es una señal de vida: la consulta llegó a la base.

## Escalate

**`TBD (owner: TBD)`.** No hay dueño declarado de la guardia ni canal de
escalamiento en el repo.

Criterio sugerido para escalar: si Postgres está arriba, la URL está
declarada y el problema persiste, o si hay datos de producción en juego (no
hay entorno de producción declarado en el repo: ver
[deploy-and-rollback.md](../deploy-and-rollback.md)).
