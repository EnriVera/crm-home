---
title: Contenedores (C4 nivel 2)
owner: TBD
sources:
  - apps/api/nitro.config.ts
  - apps/api/package.json
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/router.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/routes.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/web/nuxt.config.ts
  - apps/web/package.json
  - apps/web/app/shared/vendor/orpc/client.ts
  - packages/contract/src/index.ts
  - packages/contract/package.json
  - packages/email/src/registry.ts
  - packages/email/package.json
  - docker-compose.yml
verified: 340e51f
status: current
---

# Contenedores

El monorepo se resuelve con bun (`package.json:workspaces` = `apps/*` y
`packages/*`) y se coordina con turbo (`turbo.json`). Hay **dos procesos
ejecutables** (`apps/api` y `apps/web`), **dos paquetes de librería
compartidos** (`packages/contract` y `packages/email`) y **dos servicios de
infraestructura** que se levantan con docker compose en desarrollo
(PostgreSQL y Mailpit).

```mermaid
flowchart LR
    user(["Freelancer<br/>navegador"])
    subgraph crm["CRM-HOME — monorepo bun"]
        subgraph webapp["apps/web — Nuxt 4"]
            spa["SPA ssr:false<br/>:5175 en dev"]
        end
        subgraph apiapp["apps/api — Nitro 3, preset bun"]
            handler["Handler único<br/>composition-root.ts"]
            rpc["Router oRPC<br/>/rpc/**"]
            legacy["2 endpoints legacy<br/>query-string + fetch crudo"]
        end
        contract["packages/contract<br/>zod + oRPC<br/>13 namespaces"]
        emailpkg["packages/email<br/>plantillas y render"]
        handler --> rpc
        handler --> legacy
    end
    pg[("PostgreSQL 17<br/>:5432")]
    mailpit["Mailpit<br/>SMTP :1025 / UI :8025"]
    user -->|"HTTPS"| spa
    spa -->|"RPCLink a /rpc<br/>credentials: include"| rpc
    spa -->|"fetch crudo"| legacy
    rpc -->|"SQL (Kysely)"| pg
    legacy -->|"SQL (Kysely)"| pg
    rpc -->|"SMTP"| mailpit
    contract -.->|"contrato compartido"| rpc
    contract -.->|"tipos del wire"| spa
    emailpkg -.->|"render de plantillas"| rpc
```

## Contenedores

| Contenedor | Tecnología | Responsabilidad | Código | Se despliega como |
|---|---|---|---|---|
| API | Bun + Nitro 3 (`preset: "bun"`) + h3 + oRPC + Kysely | Único backend: expone `GET /health`, el router oRPC de `/rpc/**` y el webhook de SES; arma el composition root (repositorios, casos de uso, telemetría, cola de emails) | `apps/api/` — handler único en `apps/api/src/http/composition-root.ts:createCompositionRoot`, declarado en `apps/api/nitro.config.ts:handlers` | Proceso de Bun en `:3000` (el dev server y el smoke e2e lo consultan en `http://localhost:3000/health`, `.github/workflows/ci.yml`) |
| Web | Nuxt 4 + Vue 3.5 + Pinia + PrimeVue, SPA (`ssr: false`) | Frontend: login con OTP, tablero, proyectos, finanzas, timer | `apps/web/` — `apps/web/nuxt.config.ts:defineNuxtConfig`, `apps/web/package.json:scripts.dev` (`nuxt dev --port 5175`) | Estáticos + server de Nitro que produce `nuxt build` (`.output/public` y `.output/server/index.mjs`, preset `node-server`) |
| Contrato | zod 4 + `@orpc/contract` | Fuente única de cada entidad, request y response; define el router raíz con **13 namespaces**: `auth`, `tasks`, `clients`, `incomes`, `expenses`, `accounts`, `transfers`, `schedules`, `config`, `types`, `categories`, `time`, `projects` | `packages/contract/` — `packages/contract/src/index.ts:rootContract` | Librería de workspace (`main: ./src/index.ts`); no es un proceso |
| Email | `@octanejs/email` + vite build | Render de las plantillas transaccionales (`otp`, `tasks`) y el registro que las resuelve por kind | `packages/email/` — `packages/email/src/registry.ts:emailTemplates` | Librería de workspace; se consume como `dist/` (`packages/email/package.json:exports`) |
| Base de datos | PostgreSQL 17 (`postgres:17-alpine`) | Persistencia de todo el dominio y de la cola `email_sending` | Esquema en `apps/api/src/infrastructure/kysely/migrations/`; tipos en `apps/api/src/infrastructure/kysely/database.ts:DatabaseSchema` | Servicio de docker compose en `:5432` (`docker-compose.yml:postgres`) |
| Mailpit | `axllent/mailpit:v1.24` pineado por digest | Servidor SMTP de desarrollo y bandeja visual para inspeccionar los correos | `docker-compose.yml:mailpit` | Contenedor de docker compose: SMTP en `:1025`, UI en `:8025` |

> Inferred: `packages/contract` y `packages/email` no son contenedores
> desplegables en el sentido de C4 (no se ejecutan solos); se listan porque
> son las fronteras de código que comparten los dos procesos y son la razón de
> que el wire no pueda divergir entre web y API.

## Transporte web → API

La API sirve todo bajo el prefijo `/rpc`: `app.all("/rpc/**", ...)` en
`apps/api/src/http/composition-root.ts:createCompositionRoot`, y el servidor
oRPC se construye con `implement(rootContract)` y sirve con el prefijo en
`handle()` (`apps/api/src/http/rpc-server.ts:createRpcServer`,
`RPC_PREFIX = "/rpc"`). La estructura del router **es** la ruta:
`/rpc/auth/session` es la procedure `auth.session`.

El cliente web vive en un único wrapper de terceros
(`apps/web/app/shared/vendor/orpc/`): `client.ts` es el archivo que importa
`@orpc/client` y arma el transporte, y el `index.ts` del mismo directorio
reexporta sus funciones (`callAuth`, `callTasks`, `callConfig`, …) y el
`ORPCError` para que ningún consumidor importe la librería directamente.

- `RPCLink` con `url: ${baseURL}/rpc`; `baseURL` sale de `VITE_API_URL` y por
  defecto es `http://localhost:3000`;
- `fetch: (input, init) => fetch(input, { ...init, credentials: "include" })`,
  porque la sesión vive en una cookie httpOnly (`crm_session`,
  `apps/api/src/http/auth/cookie.ts:SESSION_COOKIE_NAME`) y el navegador sólo
  la reenvía si la llamada opta por credenciales;
- el sobre de oRPC es el estándar: entrada `{json: input}` y respuesta
  `{json: output}` (`StandardRPCCodec`); los errores, en cambio, salen planos
  (`{defined, code, status, message}`) por el plugin de la API
  (`apps/api/src/http/rpc-server.ts:apiErrorEnvelopePlugin`).

### Los dos endpoints que NO son oRPC

`tasks/types-for-form` y `tasks/categories-by-type` quedan fuera del
servidor oRPC y los sirve a mano el router
(`apps/api/src/http/router.ts:createRpcHandler`):

- su wire no es el de oRPC: devuelven un **array JSON plano**, no el sobre
  `{json: ...}`;
- su entrada viaja en el **query string**, no en el body: los handlers leen
  `getQuery(event)` (`apps/api/src/http/tasks/tasks-routes.ts`);
- el frontend los consume con un **`fetch` crudo**, no con el cliente oRPC
  (`apps/web/app/shared/vendor/orpc/client.ts:callCategoriesByType`);
- aceptan kebab-case y camelCase en el path
  (`/rpc/tasks/types-for-form` y `/rpc/tasks/typesForForm`,
  `/rpc/tasks/categories-by-type` y `/rpc/tasks/categoriesByType`);
- exigen sesión: sin cookie válida contestan `401` con
  `{defined: true, code: "UNAUTHORIZED", message: "Authentication required"}`.

```mermaid
flowchart TB
    web["apps/web"]
    subgraph api["apps/api — /rpc/**"]
        orpc["Servidor oRPC<br/>13 namespaces<br/>body: {json: input}"]
        legacy["Router manual<br/>2 endpoints de tasks<br/>query string"]
    end
    web -->|"RPCLink · POST · credentials: include"| orpc
    web -->|"fetch crudo · POST · query string"| legacy
    orpc -->|"{json: output}"| web
    legacy -->|"array JSON plano"| web
```

> Inferred: la decisión de dejar esos dos endpoints fuera de oRPC es
> deliberada y reversible en cualquier momento —el comentario de
> `apps/api/src/http/router.ts` explica que moverlos cambiaría su wire—; por
> eso conviven dos estilos de llamada en el mismo cliente.

## Superficie HTTP de la API

| Ruta | Método | Qué es | Dónde se monta |
|---|---|---|---|
| `/health` | GET | Sonda de liveness; no toca la base | `apps/api/src/http/routes.ts:createHealthRoute` |
| `/rpc/**` | ALL | Router oRPC + los 2 endpoints legacy + `/rpc/health` | `apps/api/src/http/router.ts:createRpcHandler` |
| `/webhooks/ses` | POST | Eventos de entrega de SES (firma SNS validada) | `apps/api/src/http/webhooks/ses-events.ts:createSesEventsHandler`; sólo se monta con `SES_EVENTS_TOPIC_ARN` |

Si la API arranca sin `DATABASE_URL` (ni `TEST_DATABASE_URL`), sólo existe
`GET /health` y `/rpc/**` responde `503 Database not configured`
(`apps/api/src/http/composition-root.ts:createCompositionRoot`).

## Open questions

- ¿El bundle estático de `apps/web` se sirve por CDN, por el server de Nitro
  que produce `nuxt build`, o por un servicio de hosting estático? No hay
  Dockerfile ni configuración de hosting en el repositorio.
- ¿Va a haber un segundo cliente (móvil, CLI) que consuma el mismo contrato
  oRPC? El contrato ya es agnóstico del cliente, pero el repo sólo tiene la
  web.
- ¿El webhook de SES va a seguir siendo de AWS o se abstrae a otro proveedor
  de eventos? Hoy el endpoint valida la firma de SNS específicamente.
