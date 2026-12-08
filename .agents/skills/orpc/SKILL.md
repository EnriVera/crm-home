---
name: orpc
description: Builds type-safe, contract-first RPC between the CRM-Home API (nitro + h3) and the Nuxt frontend (apps/web) using oRPC. Triggers on "orpc", "oRPC", "@orpc/client", "@orpc/server", "rpc procedure", "add an endpoint", "expose a procedure", "contract-first API", "zod schema for the API", "infrastructure/", orpc-bridge, or any task that adds or consumes a backend procedure for CRM-Home. Pairs with `@crm/contract` (the workspace package with the shared zod schemas) — every procedure's input and output type comes from there, not from inline zod. Reach for this skill before writing a new nitro handler, an orpc-bridge procedure, or a frontend orpc call.
user-invocable: false
allowed-tools: Read(apps/api/src/http/router.ts), Read(apps/api/src/http/orpc-bridge.ts), Read(packages/contract/src/**), Read(apps/web/app/shared/vendor/orpc/**), Bash(bun run --filter @crm/api typecheck), Bash(bunx --bun shadcn@latest info --json)
---

# oRPC (CRM-Home)

oRPC is the type-safe RPC layer that connects the frontend to the single backend at `apps/api` (nitro + h3). The frontend is `apps/web`, a Nuxt 4 + Vue 3.5 SPA. The full oRPC documentation is in `llms-full.txt` in this directory — read it for the spec, use this file for the CRM-Home conventions.

## The single source of truth: `@crm/contract`

Every API procedure in CRM-Home is defined against a **zod schema in `packages/contract/src/`**. The backend, the bridge, and the frontend all import the same schema, so types cannot drift.

```text
packages/contract/src/
├── task/         # Task, TaskState, TaskInput, TaskPatch, TaskMoved, …
├── schedule/     # the sche_* recurring rules and the timer_* wire
├── client/       # Client, ClientInput, ClientPatch
├── auth/         # OtpDigits, SessionUser, theme / profile schemas
├── config/       # UserConfig, Type, Category, Account, App, Currency
├── finance/      # the inco_* / expe_* / tran_* wire
├── shared/       # identifiers, money, pagination, result, errors
└── index.ts      # barrel — import { … } from "@crm/contract"
```

**Rule:** never inline a zod schema in `apps/api` or `apps/web` for an entity that already has a contract schema. If a schema is missing from `@crm/contract`, add it there first, then import it from both sides.

## The three layers

| Layer | Lives in | What it does |
| --- | --- | --- |
| **Domain schema** | `packages/contract/src/<bc>/` | zod schema + inferred TS type. No orpc, no nitro, no Vue. |
| **Backend procedure** | `apps/api/src/http/<entity>/` (one folder per entity) | uses the contract schema as the procedure input/output. Calls a use case from `application/`. The dispatcher in `apps/api/src/http/router.ts` resolves the session and injects the user id. |
| **Bridge + frontend client** | `apps/api/src/http/orpc-bridge.ts` (wire protocol), `apps/web/app/shared/vendor/orpc/` (transport), `apps/web/app/infrastructure/<bc>/` (adapters) | the wire protocol lives in the bridge; the transport is configured once in the vendor wrapper; the adapters map the wire to the frontend domain shapes. |

The bridge `apps/api/src/http/orpc-bridge.ts` is the only place that speaks
the oRPC wire protocol on the server: it unwraps the `{ json: input }`
envelope the client sends, materializes an h3-shaped event for the handler,
and wraps the result (or the error) back into the oRPC envelope. The
handlers stay plain h3 handlers — the router is a dispatch table, not an
`@orpc/server` router. On the frontend,
`apps/web/app/shared/vendor/orpc/client.ts` is the **only** place that
imports `@orpc/client`.

## How to add a new procedure (5 steps)

1. **Schema first.** Add (or extend) the zod schema in `packages/contract/src/<bc>/contracts.ts`. If you need a new bounded context, create the folder and export it from its `index.ts`.
2. **Use case in backend.** Add a use case in `apps/api/src/application/<entity>/` (if it does not exist yet). A use case is a class with an `execute(input): Promise<Output>` method that depends on the ports in `apps/api/src/domain/ports/` and throws a domain error when it cannot finish. The handler catches it and maps it to a status.
3. **Bridge the procedure.** Add the handler to `apps/api/src/http/<entity>/<action>.ts` and register it in the `procedures` array of `createRpcHandler` (`apps/api/src/http/router.ts`) with its method and its path under `/rpc/` — `{ method: "POST", path: "/tasks/list" }`. The composition root mounts that router at `/rpc/**`.
4. **Vendor client surface.** Extend `apps/web/app/shared/vendor/orpc/client.ts`: add the procedure to the `*Procedure` / `*ProcedureMap` types and to the `call*` helper that walks the router path. The helper takes a literal segment list, never user input.
5. **Adapter on the frontend.** Implement the mapping in `apps/web/app/infrastructure/<bc>/orpc-<bc>.ts`: the adapter calls the `call*` helper and converts the snake_case wire into the camelCase domain shape from `apps/web/app/domain/<bc>/entities.ts`. The composable in `apps/web/app/shared/composables/use-<action>-<entity>.ts` wires the adapter to the screen.

## Error mapping

The API maps its domain errors to HTTP status codes in `apps/api/src/http/error-mapping.ts` (one `code` → status table shared by every module).

On the frontend, `apps/web/app/shared/vendor/orpc/index.ts` re-exports `ORPCError` so consumers can do `instanceof` checks without importing `@orpc/client` themselves. The auth adapter (`apps/web/app/infrastructure/auth/orpc-auth.ts`) is the reference for the per-code mapping: it folds the orpc code / HTTP status into a small set of domain error codes (`validation`, `unauthenticated`, `rate_limited`, …) and throws `AuthCallError`. The other adapters surface the failure to their composable, which exposes it as an `error` ref (a message string) the view renders.

Do not branch on the orpc code in components or composables: translate it in the adapter.

## Auth middleware (PRD-v2 §6.1, §8.1)

The session cookie (`crm_session=…`) is set by the API on OTP validation. The cookie is:

- `httpOnly`, `secure`, `sameSite: 'lax'`
- 30-day expiry with sliding renewal
- The orpc client in `apps/web/app/shared/vendor/orpc/client.ts` uses `credentials: 'include'` so the browser sends the cookie automatically

On the server, `createRpcHandler` (`apps/api/src/http/router.ts`) resolves the
session from the cookie and injects the user id as the `x-user-id` request
header; the handlers read it with `readUserId(event)` from
`apps/api/src/http/request-user.ts` and never read the cookie themselves. A
use case that needs the current user reads it from the request — never from
the URL, never from a body field.

## Data fetching in the frontend

`apps/web/app/shared/vendor/orpc/` exposes one narrow helper per bounded context (`callAuth`, `callTasks`, `callFinance`, `callAccounts`, `callTimers`, `callClients`, `callConfig`), each with its own `*ProcedureMap` type so the input and output are checked at the call site.

There is **no** query cache in the frontend today: `@tanstack/vue-query` is declared in `apps/web/package.json` but no module imports it yet. The screens read state from composables that hold plain refs (`isLoading`, `error`, the entity list) and call the adapters directly. If you add a cache, do it in the composable layer — the adapters keep talking to the API through the vendor wrapper.

## Common mistakes to avoid

- **Inline zod.** If the schema is reused (entity input + entity output), it lives in `@crm/contract`, not in `apps/api` and not in `apps/web`.
- **Direct orpc calls from a component.** Components call composables, composables call adapters, adapters call the vendor wrapper. The bridge is not bypassed.
- **`userId` in the body.** The dispatcher resolves the session and injects `x-user-id`. A use case that needs the current user reads it from the request — never from a body field, never from a query param, never from a URL segment.
- **Throwing across layer boundaries.** A use case throws a domain error; the handler maps it with `mapDomainErrorToStatus` and returns the error envelope. Components branch on the result, they do not `try/catch`.
- **Two schemas for the same concept.** If `apps/api` and `apps/web` end up with a different zod schema for the same entity, the contract package is the place that broke. Fix it there, not in the consumers.
- **The session IS the user.** The `session` procedure returns `{ user }`
  (id, email, name, studio, userTheme); there is no separate `me` call, and
  `updateProfile` / `updateTheme` return the updated user too.

## Catalog reference

`llms-full.txt` in this directory is the full oRPC documentation. Reach for it when:

- You need a feature not covered here (links, event iterators, AI tools, SSE, etc.).
- You are debugging a transport issue and need the Streamable HTTP spec details.
- You are writing a `middleware` (OpenAPI metadata, auth scopes, rate limiting) and need the middleware API.
- You are wiring a non-Node client (browser extension, mobile) and need the client setup variants.

Do not paste oRPC documentation into responses. Read the file with `read` and answer from it.
