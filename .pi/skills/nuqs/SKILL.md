---
name: nuqs
description: "Trigger: nuqs, @octanejs/nuqs, useQueryState, useQueryStates, parseAsInteger, parseAsStringLiteral, parseAsBoolean, search params, URL state, query string state, deep-link. URL search-params state in the CRM-Home frontend (apps/web). Use when persisting component state in the URL (active tab, drawer open state, filter, pagination, sort, search), sharing deep-links, or syncing state across browser back/forward."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.0"
---

# nuqs

## Status — nuqs is NOT used by this project

**No `nuqs` package is a dependency of this repo.** `apps/web/package.json`
(the only frontend: Nuxt 4 + Vue 3.5) declares no `nuqs` and no module
imports one. `@octanejs/nuqs` was the Octane binding used by the retired
Octane app; the Octane app, the `octane` runtime and that binding are gone
from the repository, so the rules below about `@octanejs/nuqs` and its React
adapter are history, not the current contract.

The URL state of the app is owned by an in-house layer (below). Use it.
Do not install `nuqs` or `@octanejs/nuqs` to solve a problem that layer
already solves; if you believe nuqs is the right tool here, say so
explicitly and get the decision recorded before adding a dependency.

## How URL state works today

Two files own it:

- `apps/web/app/router/search-schemas.ts` — one zod schema per route
  (`config`, `tasks`, `schedules`, `clients`, `incomes`, `expenses`,
  `transfers`). Every field is optional, so a bare route always parses.
- `apps/web/app/shared/composables/use-route-search.ts` —
  `useRouteSearch(routeName)` returns `{ params, set }`:
  - `params` is a computed of the parsed query; invalid params are dropped
    and never reach the screen.
  - `set(partial)` merges with the current params, re-validates and writes
    the query with `router.replace` (so the back button keeps working
    through the router history).

A screen uses it like this:

```ts
const { params, set } = useRouteSearch("config");
// params.tab is "perfil" | "estados" | "tipos" | … | undefined
set({ tab: "tipos" });
```

## Conventions

- **The zod schema is the only contract.** Add the param to
  `search-schemas.ts` first, then read it from `params`.
- **One key per field, camelCase** — it shows up verbatim in the URL.
- **Drawer / edit state lives in the URL too** (`?tab=tipos&drawer=new&edit=<id>`),
  so a deep-link opens the same drawer.
- **Invalid values are dropped, not thrown.** `set` re-validates the merged
  query and skips the write when it does not parse.
- **No server-side loader.** The app is a SPA (`ssr: false`), so there is no
  request-scoped parsing entry point.

## Background — the retired Octane binding

For the record, the binding this skill used to document was
`@octanejs/nuqs@0.1.45`, a vendored port of nuqs 2.9.1 onto the Octane
hooks. Its API is nuqs upstream's: `useQueryState(key, parser.withDefault(x))`,
`useQueryStates({ a: parserA, b: parserB })`, a `NuqsAdapter` mounted once at
the root, and parsers such as `parseAsString`, `parseAsInteger`,
`parseAsBoolean`, `parseAsStringLiteral([...])`, `parseAsJson(schema)` and
`createParser({ parse, serialize })` — every parser chains `.withDefault(...)`
so the value type is never `T | null`. Nuqs upstream is React-only, which is
why the Octane port existed; the Vue equivalent in this repo is the
`useRouteSearch` layer, not a nuqs port.

## References

- <https://nuqs.dev/docs/basic-use> — upstream nuqs docs (API semantics; the
  semantics still describe what a URL-state layer should do).
- `apps/web/app/router/search-schemas.ts` and
  `apps/web/app/shared/composables/use-route-search.ts` — the layer the app
  actually uses.
- Sibling skills: `tanstack`, `xstate`, `nitro`, `h3`, `orpc`.
