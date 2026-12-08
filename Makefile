# CRM-HOME — tooling raíz del monorepo
# Fallback documentado (D1): si turbo falla con bun.lock (formato texto v2),
# los mismos scripts se ejecutan con:
#   bun --filter '@crm/api' run test
#   bun --filter './apps/*' run build
#   bun run <task>   (en el directorio del paquete correspondiente)

.DEFAULT_GOAL := help

# turbo vive en node_modules/.bin, que no está en el PATH de make (bun run sí
# lo agrega). bunx lo resuelve localmente, sin red.
TURBO := bunx turbo

# El runtime de contenedores. Kiri habla el mismo lenguaje que docker, así que
# los targets de infra no saben cuál de los dos los corre: los `kiri-*` de
# abajo reinvocan estos mismos con COMPOSE pisado.
COMPOSE ?= docker compose

# Backend + SPA de Nuxt a la vez: el API en 3000 y el SPA en 5175, con la
# salida de cada uno etiquetada por turbo. Requiere la infra (make up) para
# que el API pueda hablar con Postgres. Desde que `apps/web` es el único
# frontend, `turbo run dev` ya son exactamente esos dos procesos.
#
# El preflight libera los puertos: un dev server que quedó vivo de una sesión
# anterior hace fallar el arranque con EADDRINUSE (y Nuxt abre un prompt
# interactivo que cuelga a turbo). Solo mata procesos que sean dev servers de
# este repo; si el puerto lo tiene otra cosa, avisa y sigue.
# El `set -a; . ./.env` no es ceremonia: bun carga ese archivo cuando ejecuta
# un script, pero no cuando corre `bunx turbo`, así que sin esto el API
# arranca sin DATABASE_URL y todo /rpc responde 503 "Database not configured"
# mientras /health sigue en verde. La otra mitad del problema vive en
# turbo.json: turbo 2.x filtra el entorno (envMode strict) y solo pasa lo
# declarado en `globalEnv`. Hacen falta las dos cosas.
dev: ## Arranca el backend (:3000) y el SPA de Nuxt (:5175) a la vez
	@tools/free-dev-ports.sh 3000 5175
	@set -a; [ -f .env ] && . ./.env; set +a; $(TURBO) run dev --filter=@crm/api --filter=@crm/web

build: ## Compila todos los paquetes (turbo run build)
	$(TURBO) run build

test: ## Ejecuta los tests de todos los paquetes (turbo run test)
	$(TURBO) run test

# Levanta postgres:17-alpine y espera a que esté healthy. Mantenido como alias
# de solo-postgres para no forzar Mailpit en flujos que no necesitan SMTP.
db-up: ## Levanta solo postgres:17-alpine y espera a que esté healthy
	$(COMPOSE) up -d postgres
	@until $(COMPOSE) exec -T postgres pg_isready -U crm -d crm_home > /dev/null 2>&1; do \
		echo "Esperando a postgres..."; \
		sleep 2; \
	done
	@echo "postgres listo en localhost:5432 (db crm_home)"

db-down: ## Detiene los servicios de docker compose
	$(COMPOSE) down

# Aplica las migraciones pendientes a la base de DESARROLLO (`crm_home`).
# Corre desde la raíz a propósito: bun lee el `.env` del directorio donde
# arranca el proceso, y el `.env` está acá. Por eso ni `cd apps/api && bun run
# db:migrate` ni `bun --filter '@crm/api' db:migrate` funcionan — los dos
# terminan con cwd en apps/api y sin DATABASE_URL.
# La base de TEST no se migra con esto: `cd apps/api && bun run test:db:setup`.
db-migrate: ## Aplica las migraciones pendientes a crm_home (idempotente)
	bun apps/api/src/infrastructure/kysely/migrate.ts

# Levanta Mailpit (SMTP :1025, UI :8025) sin postgres. Útil cuando solo se
# quieren inspeccionar emails sin levantar la base de datos. Override de
# puertos via docker-compose.override.yml (no commitear overrides locales).
mail-up: ## Levanta solo Mailpit (SMTP localhost:1025, UI http://localhost:8025)
	$(COMPOSE) up -d mailpit
	@echo "Mailpit listo en http://localhost:8025 (SMTP localhost:1025)"

mail-down: ## Detiene solo Mailpit
	$(COMPOSE) stop mailpit

# Levanta postgres + mailpit. Es el target canónico para dev local end-to-end.
# Si algún puerto está ocupado, parar el servicio local correspondiente o usar
# un docker-compose.override.yml (no versionado).
up: ## Levanta postgres + mailpit y espera a que ambos estén healthy
	$(COMPOSE) up -d
	@until $(COMPOSE) exec -T postgres pg_isready -U crm -d crm_home > /dev/null 2>&1; do \
		echo "Esperando a postgres..."; \
		sleep 2; \
	done
	@echo "postgres listo en localhost:5432"
	@echo "Mailpit listo en http://localhost:8025 (SMTP localhost:1025)"

down: ## Detiene todos los servicios de docker compose
	$(COMPOSE) down

# Kiri (https://github.com/libracoder/kiri) como runtime en lugar de Docker.
# Es el mismo docker-compose.yml y los mismos targets: lo único que cambia es
# quién los corre. `kiri-dev` no toca contenedores — los dev servers son
# procesos locales — y existe solo para que el trío sea coherente.
kiri-up: ## Como `up`, con Kiri en lugar de Docker
	$(MAKE) COMPOSE="kiri compose" up

kiri-down: ## Como `down`, con Kiri en lugar de Docker
	$(MAKE) COMPOSE="kiri compose" down

kiri-dev: dev ## Igual que `dev`: los dev servers no dependen del runtime

help: ## Lista los targets disponibles
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-12s\033[0m %s\n", $$1, $$2}'

.PHONY: dev build test db-up db-down db-migrate mail-up mail-down up down \
	kiri-up kiri-down kiri-dev help
