---
name: orpc
description: Builds and consumes the type-safe RPC layer between the CRM-Home API (nitro + h3) and the Nuxt frontend (apps/web) with oRPC 1.15.4. Triggers on "orpc", "oRPC", "@orpc/client", "@orpc/server", "rpc procedure", "add an endpoint", "expose a procedure", "contract-first API", "zod schema for the API", "orpc-bridge", "rpc-server", "rpc-context", "/rpc/… answers 404", "could not match", or any task that adds or consumes a backend procedure. The contract (`@crm/contract`) is the source of the wire — `rootContract`'s keys ARE the segments the frontend sends. Reach for this skill before writing anything under `apps/api/src/http/`, before changing the transport, and before adding a frontend orpc call.
user-invocable: false
allowed-tools: Read(apps/api/src/http/rpc-server.ts), Read(apps/api/src/http/rpc-context.ts), Read(apps/api/src/http/router.ts), Read(apps/api/src/http/error-mapping.ts), Read(packages/contract/src/**), Read(apps/web/app/shared/vendor/orpc/**), Bash(bun run --filter @crm/api typecheck)
---

# oRPC (CRM-Home)

oRPC is the RPC layer between `apps/api` (nitro + h3) and `apps/web` (Nuxt 4 +
Vue 3.5). It is pinned at **1.15.4** — `@orpc/server` in the API,
`@orpc/contract` in the contract package, `@orpc/client` in the web app.

The API serves a **real oRPC server**: `apps/api/src/http/rpc-server.ts` builds
the router with `implement(rootContract)` and mounts it with
`handle(request, { prefix: "/rpc" })`. The hand-written dispatch table is
gone (T2b, `odd/tasks/prd-v5-backend-foundation.md` L10).

**Version warning.** The upstream docs are <https://orpc.dev/docs>. The copy
vendored next to this file (`llms-full.txt`) is the **v2** documentation; this
repo runs **v1**, where the behaviour of the installed library is the one in
`node_modules/@orpc/**`. When the two disagree, the installed source wins — for
example v2 replaced the strict-GET plugin with an `allowMethods` option, and
that change is **not** what this repo runs.

## Activation Contract

Activate when:

- you add or change a procedure (contract, server, client call);
- you change the transport (the server, the codec, the plugins, the prefix);
- `/rpc/…` answers the wrong thing (404, 405, a wrong error code);
- you add a namespace (contract → procedures → use cases → port → adapter →
  client segment → adapter → composable).

Do NOT activate for plain h3 or nitro work — see `.pi/skills/h3/SKILL.md` and
`.pi/skills/nitro/SKILL.md`.

## The wire, file by file

| Piece | File |
| --- | --- |
| Root contract — its keys are the segments the frontend sends | `packages/contract/src/index.ts` |
| Contract of one namespace (schemas + `.errors()`) | `packages/contract/src/<ctx>/contracts.ts` |
| The oRPC server: router, handler, plugins | `apps/api/src/http/rpc-server.ts` |
| The context: cookies in, `Set-Cookie` out | `apps/api/src/http/rpc-context.ts` |
| The h3 entry point + the three hand-served endpoints + the plain-text 404 | `apps/api/src/http/router.ts` |
| Wiring of the use cases into the server | `apps/api/src/http/composition-root.ts` |
| Domain error → HTTP status (the allow-list) | `apps/api/src/http/error-mapping.ts` |
| The vendor door — the only place that imports `@orpc/client` | `apps/web/app/shared/vendor/orpc/client.ts` (re-exported by `apps/web/app/shared/vendor/orpc/index.ts`) |

## Hard Rules

- **The contract is the source of the wire.** `rootContract`'s keys
  (`packages/contract/src/index.ts`) are the path segments of the API, and the
  server is built from it, so a procedure that is not in the contract cannot
  be served and a contract nobody serves is dead code. The client segment and
  the contract key must match **character for character**: `projects` in
  `rootContract` is `/rpc/projects/*`, and the client walks `["projects",
  procedure]`.
- **The mount prefix goes in `handle()`, never in the constructor.**
  `new RPCHandler(router, { prefix })` is not a thing: `prefix` is not an
  option of the constructor at all (`RPCHandlerOptions` takes the plugins, the
  interceptor lists, the matcher `filter` and the serializer options — no
  `prefix`), it is an option of `handle()`. Written correctly it is
  `handler.handle(request, { prefix: "/rpc", context })`
  (`apps/api/src/http/rpc-server.ts`). Written wrongly the prefix is dropped
  and the handler answers "no match" for a path that is correct. **Seven
  rounds were spent on this** (L6): the fix was one argument in the wrong
  place. The RPC path is *structural* — it is the router's own property path
  (`/rpc/auth/session` → `auth.session`), never metadata.
- **`oc.prefix` and `oc.route` do not decide the RPC path.** They are OpenAPI
  routing metadata. In v1 `.prefix` only touched procedures that declared a
  `path` of their own; the router-derived path the RPC matcher uses is
  untouched. Use them for OpenAPI only.
- **Every procedure declares its `.errors({})` map.** oRPC validates a thrown
  error against that map (`validateORPCError`): a code that is not declared
  there, or a status that does not match the declared one, comes back to the
  client as `defined: false` instead of `defined: true` — the error stops
  being a declared error of that procedure, and the frontend, which maps
  failures by code (`apps/web/app/infrastructure/auth/orpc-auth.ts`), can no
  longer trust the code it gets. See `packages/contract/src/project/contracts.ts`
  (`projectsErrors`) and `packages/contract/src/auth/contracts.ts`.
- **Domain error codes live in `apps/api/src/http/error-mapping.ts`, and
  `STATUS_BY_CODE` is an allow-list.** A code that is not in the table is not
  a domain error: it is answered as a 500 server failure, not as the 404 or
  409 it should be. A new namespace that throws its own codes has to add them
  to that table, with the same status the contract declares.
- **Cookies travel in the oRPC context; a procedure returns a value, not a
  `Response`.** The incoming cookie is in `context.cookies`; the outgoing
  `Set-Cookie` is appended to `context.resHeaders`
  (`apps/api/src/http/auth/auth-routes.ts`), and the `ResponseHeadersPlugin`
  merges it into the response — success or error. A procedure returns the
  value the contract declares.
- **A GET procedure declares its method.** `RPCHandler` enables the
  `StrictGetMethodPlugin` by default, so a GET to a procedure that does not
  declare `.route({ method: "GET" })` answers **405
  METHOD_NOT_SUPPORTED** (`packages/contract/src/auth/contracts.ts` declares
  it for `auth.session`). The client speaks POST for every call, so the GET
  route is a capability, not what the app uses.
- **The identity is the session cookie.** `requireUserId(context)`
  (`apps/api/src/http/request-user.ts`) resolves it; the user id never travels
  in the body, in a query param or in a header.

## The shape of a namespace

`projects` is the reference slice, end to end:

```text
packages/contract/src/project/contracts.ts        the contract (schemas, .errors)
        ↓
apps/api/src/http/project/project-routes.ts       the procedures (input → use case → wire)
        ↓
apps/api/src/application/projects/                the use cases (execute(input))
        ↓
apps/api/src/domain/ports/project-repository.ts   the port (no business rule)
        ↓
apps/api/src/infrastructure/kysely/project-repository.ts   the adapter (SQL)
        ↓
apps/web/app/shared/vendor/orpc/client.ts         the client segment (["projects", …])
        ↓
apps/web/app/infrastructure/project/orpc-project.ts          the adapter (wire → domain)
        ↓
apps/web/app/shared/composables/use-projects.ts   the composable (state + actions)
```

Every layer is a separate file, and each one is where its own rule lives: the
contract owns the wire shape, the procedures own the mapping to the domain,
the use case owns the rule, the port owns the interface, the adapter owns the
SQL, the client owns the segment, the web adapter owns the snake_case →
camelCase mapping, the composable owns the state.

## How to add a procedure

1. **Contract first.** Add the schemas and the procedure to
   `packages/contract/src/<ctx>/contracts.ts`, with its `.errors({})` map.
   A schema for an entity that already has one does not get re-declared.
2. **Server.** Add the procedure to `apps/api/src/http/<ctx>/<ctx>-routes.ts`
   and register it in the router of `apps/api/src/http/rpc-server.ts` under
   the same key the contract has. A procedure that is not registered cannot
   be called; a key that does not match the contract's breaks the path.
3. **Domain.** Use case → port → adapter, wired in
   `apps/api/src/http/composition-root.ts`.
4. **Client.** Add the procedure to the `*Procedure` / `*ProcedureMap` types
   of `apps/web/app/shared/vendor/orpc/client.ts` and to the `call*` helper
   that walks the segment list. The segment list is always literal, never
   user input.
5. **Web.** The adapter in `apps/web/app/infrastructure/<ctx>/orpc-<ctx>.ts`
   maps the wire to the domain shapes; the composable in
   `apps/web/app/shared/composables/` (e.g. `use-projects.ts`) holds the
   state.
6. **Prove it.** The integration test of the namespace, written the way
   `apps/api/src/http/project/project-routes.integration.test.ts` is: it
   drives the real app (`createAppFetch`) and asserts the wire — path,
   envelope, status, error code — not the internals.

## Two error maps that have to agree

| Map | File | What it decides |
| --- | --- | --- |
| The contract's `.errors({})` | `packages/contract/src/<ctx>/contracts.ts` | which codes the client may see, and their status |
| `STATUS_BY_CODE` | `apps/api/src/http/error-mapping.ts` | the status a domain error becomes |

They have to say the same thing: a code that only one of them knows is a bug
in one direction (the client gets `defined: false`) or in the other (the
domain error is answered as a 500). The API's own error envelope is flat —
`{ defined, code, status, message }` — and it is built at the edge, in
`apps/api/src/http/rpc-server.ts`.

## What is NOT true today

- **There is no oRPC server for OpenAPI.** No `OpenAPIHandler`, no
  `StandardOpenAPIGenerator`, no `@orpc/openapi` dependency. Do not go
  looking for a generator that is not there.
- **The frontend's client is hand-written.**
  `apps/web/app/shared/vendor/orpc/client.ts` spells the input and output
  types of each procedure in its own `*ProcedureMap`; there is no
  contract-derived client (`createContractClientFactory` does not exist in
  `@orpc/client` 1.15.4). The projects namespace borrows its wire types from
  the contract (`@crm/contract/project`) — do the same for a new namespace
  when the contract already declares the shape.
- **Three endpoints are still served by hand** (`apps/api/src/http/router.ts`),
  and that is deliberate:
  - `tasks/types-for-form` and `tasks/categories-by-type` return a bare JSON
    array and read their input from the **query string**, so their wire is
    not oRPC (no `{json: …}` envelope) and moving them would change the wire.
    `categories-by-type` is still consumed by the task drawer through the raw
    `fetch` in `callCategoriesByType`; `types-for-form` has no frontend
    caller left (the drawer uses `types.list`) but is still served and still
    covered by `apps/api/src/http/tasks/tasks-routes.integration.test.ts`.
  - `health` answers plain JSON, not the oRPC envelope. Note that
    `/rpc/health` currently serialises a promise and answers `{}`; the probe
    that answers `{status, timestamp}` is `GET /health`, the nitro route.
- **There is no query cache in the frontend.** `@tanstack/vue-query` and
  `@orpc/tanstack-query` are declared in `apps/web/package.json` and imported
  by nothing. The screens read plain refs (`isLoading`, `error`, the list)
  from the composables.
- **An unknown path is a plain-text 404**, not an oRPC error: `Not Found`,
  `text/plain` (`apps/api/src/http/router.ts`).

## Proving a change of the transport

A change of the transport (the server, the codec, the plugins, the prefix) is
proven with the **transport discriminator suite**:
`apps/api/src/http/rpc-server.namespaces.integration.test.ts`.

- A **discriminator** is an assertion that cannot pass on the base: a GET to
  a POST-only procedure answers **405 METHOD_NOT_SUPPORTED** (oRPC's strict-GET
  plugin) where the old dispatch table answered 404 (it knew paths, not
  methods). 405 proves, from the outside, that the request went through
  oRPC. That assertion is the RED of a transport change.
- A **preservation** assertion (the six paths, the session GET, the
  `Set-Cookie`, the plain-text 404) passes on the base too, because it
  asserts that nothing moved. It is a regression guard, never the proof that
  the transport changed. Do not present it as the RED.

When the transport changes, compare against the base commit with a scratch
copy of it outside the worktree (`mktemp -d`), never with a committed test
that reads git history: the differential must show the intended deltas and
nothing else. The integration suites need the test database
(`bun run test:db` in `apps/api`); they fail loudly when `TEST_DATABASE_URL`
is missing rather than skipping.

## Decision Gates

| Need | Action |
| --- | --- |
| Add a procedure | Contract → procedures → use case → port → adapter → client segment → web adapter → composable, in that order. |
| Change the wire of a procedure | The wire is the truth: it is what the frontend and the suites depend on (L10). Correct the contract to match the wire, not the other way round, and say which one moved. |
| Serve a path that is not in the contract | It cannot be served by the oRPC server. Either add it to the contract or keep it hand-served, and say why (the three endpoints above are the precedent). |
| Add an error code | Add it to the contract's `.errors({})` **and** to `STATUS_BY_CODE`, with the same status. |
| Make a procedure answer GET | Declare `.route({ method: "GET" })` in the contract, or the strict-GET plugin answers 405. |
| Debug "no match" / 404 on `/rpc/…` | Check, in this order: the prefix is on `handle()`, not on the constructor; the segment matches the contract key character for character; the procedure is registered in the router of `rpc-server.ts`. |
| Generate OpenAPI | There is none. Say so, do not wire one into a procedure change. |

## Output Contract

When extending the oRPC surface:

- The contract declares the wire, the `.errors()` map and the method; the
  server implements it against that contract; the client spells the same
  shapes.
- The prefix stays in `handle()`; `oc.prefix` / `oc.route` are OpenAPI only.
- A domain error code is in `STATUS_BY_CODE` with the status the contract
  declares.
- The session is the identity, and `userId` never travels in the body.
- A transport change ships with a discriminator (fails on the base, passes on
  the change) plus the preservation assertions, and a differential against
  the base that shows only the intended deltas.

## References

- <https://orpc.dev/docs> — upstream oRPC documentation (this repo runs v1;
  the vendored `llms-full.txt` in this directory is the v2 doc).
- `odd/tasks/prd-v5-backend-foundation.md` — L6 (the diagnosis), L7 (the
  shape of the restoration), L8–L11 (the auth namespace, the transport
  discriminator, the carry-overs).
- `apps/api/src/http/rpc-server.ts` — the server.
- `apps/api/src/http/rpc-context.ts` — the context.
- `apps/api/src/http/error-mapping.ts` — the error allow-list.
- `packages/contract/src/index.ts` — `rootContract`.
- `apps/api/src/http/rpc-server.namespaces.integration.test.ts` — the
  transport discriminator suite.
- `apps/web/app/shared/vendor/orpc/client.ts` — the client.
