---
name: tanstack
description: "Trigger: tanstack, @tanstack, vue-query, tanstack query, tanstack router, tanstack table, tanstack form, tanstack db, useQuery, queryClient. TanStack in the CRM-Home frontend (apps/web). Use when evaluating TanStack Query for the composables that today hold plain refs, or when a screen needs caching, infinite queries, mutations or optimistic updates that grow beyond the current scope."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.0"
---

# Tanstack

## Status — declared, not wired

`apps/web/package.json` declares two TanStack packages:

- `@tanstack/vue-query` (5.104.1)
- `@orpc/tanstack-query` (1.15.4)

**No module in `apps/web` imports them yet.** The screens today read state
from composables that hold plain Vue refs (`isLoading`, `error`, the entity
list) and call the adapters in `apps/web/app/infrastructure/<bc>/` directly.
`apps/web/eslint.config.ts` already lists `@tanstack/vue-query` and
`@orpc/tanstack-query` as framework packages that `app/domain/` may not
import, so the dependency boundary for a future adoption is already drawn.

This skill exists so the next agent makes a deliberate decision about
**which** TanStack package, **why**, and **what the migration path looks
like** — not so TanStack gets installed blindly.

## Activation Contract

Activate ONLY when:

- The user is explicitly evaluating TanStack for a new module
  (`/pagos`, `/reportes`, `/dashboard avanzado`).
- The user proposes replacing the `ref`-based composables with
  `@tanstack/vue-query`.
- A new screen needs >50 rows of tabular data with sorting/filtering and
  the current pattern (server-side + native table) becomes painful.

If none of the above, do NOT activate. The existing patterns work.

## Hard Rules

- **The Vue adapter, not the React one.** `@tanstack/vue-query` is the
  adapter for this stack; `@tanstack/react-query` drags React's scheduler
  into a Vue app and is never the answer here.
- **Keep the vendor-wrapper rule.** The orpc transport stays in
  `apps/web/app/shared/vendor/orpc/`; a query layer consumes the `call*`
  helpers or the adapters, it does not import `@orpc/client` itself.
- **`@tanstack/vue-query` composes with the adapters, it does not replace
  them.** The wire → domain mapping lives in
  `apps/web/app/infrastructure/<bc>/` and must stay there.
- **`@tanstack/react-start` is a fullstack framework** — out of scope; it
  would replace the whole app.
- **`@tanstack/table` for grids** is framework-agnostic (headless table
  logic). Use it only when a screen explicitly asks for
  sortable/filterable/virtualized tables.
- **`@tanstack/db` and `@tanstack/ai` are newer** — out of scope; the app
  has no synced-collections or LLM middleware needs.

## Decision Gates

| Need | Action |
| ------ | -------- |
| Data fetching for a new screen | Follow the existing pattern: a composable in `apps/web/app/shared/composables/` with `isLoading` / `error` refs that call an adapter. If the user wants query devtools, infinite scroll or mutations, evaluate `@tanstack/vue-query` (not the React adapter). |
| Mutations + optimistic updates across screens | The current pattern does not cover this well. If the user asks, propose `@tanstack/vue-query` + a thin composable per screen that keeps the existing `{ params, set }` / `useRouteSearch` URL contract. |
| Sortable/filterable/virtualized grid | Propose `@tanstack/table` (headless) with a native `<table>` view. |
| Multi-step form with validation | The app uses zod + vee-validate (`@vee-validate/zod` is a dependency). TanStack Form is a fair upgrade only if forms grow beyond a handful of fields with cross-field validation. |
| Router replacement | Do NOT migrate. Routing is vue-router with the canonical table in `apps/web/app/router/routes.ts` (PRD-v4 §12). |
| Fullstack framework replacement | Out of scope. |

## Execution Steps

### If adopting `@tanstack/vue-query`

1. Read the current composables (`apps/web/app/shared/composables/use-*.ts`)
   to understand the contract they expose: `isLoading`, `error`, the entity
   list and the imperative actions.
2. Confirm with the user whether the goal is to add capabilities (devtools,
   infinite scroll, mutations) or to replace the composables outright. The
   first is a thin wrapper; the second is a wider refactor.
3. If green-lit, wire the `QueryClient` in a Nuxt plugin and migrate ONE
   composable first. The adapters stay untouched.
4. Do not migrate the rest until the first one is stable.

### If evaluating `@tanstack/table` for a new grid

1. Identify the table's data shape (server-side or client-side, sortable
   columns, filterable columns, pagination strategy).
2. Install `@tanstack/table-core` and pair it with a thin composable that
   returns the column model.
3. Render with a native `<table>` + Tailwind.

## Output Contract

When TanStack is adopted:

- Only the package per domain — never the React adapter.
- The new composable lives in `apps/web/app/shared/composables/` with a
  contract that mirrors today's pattern, so the views do not change.
- The orpc transport stays in `apps/web/app/shared/vendor/orpc/`.
- Migration of existing screens is a separate change with its own commit —
  never bundled with the initial installation.

## References

- <https://tanstack.com> — official portal (multiple products).
- <https://tanstack.com/query/latest> — Query docs (the most relevant
  package for this app today).
- <https://tanstack.com/router/latest> — Router (not recommended here).
- `apps/web/app/shared/composables/` — the composables a TanStack layer
  would have to match.
- `.agents/skills/orpc/SKILL.md` — the vendor-wrapper and adapter rules any
  TanStack integration must follow.
