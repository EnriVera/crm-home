---
name: primeui-pro
description: Builds and changes data tables/grids, schedulers (calendar), gantt charts (Timeline view), task boards (Board/kanban view) and rich text editors in apps/web with PrimeUI Pro for Vue (vue.primeuipro.dev). Triggers on "PrimeUI Pro", "primeuipro", "DataGrid", "DataGridUI", "@primeui/vue-datagrid", "data grid", "table", "grid", "scheduler", "calendar view", "gantt", "timeline view", "task board", "taskboard", "kanban", "board view", "text editor", "rich text", "comments editor", or any task that adds or changes a table of tasks, clients, incomes, expenses, transfers, timer sessions or settings. Mandatory for those families (decided 2026-12-25); charts are NOT PrimeUI Pro (they use TanStack Charts, see docs/frontend-stack.md).
user-invocable: false
---

# PrimeUI Pro for Vue in CRM-HOME

## When to use

Any table/grid, scheduler, gantt/timeline, task board/kanban or rich text editor in
`apps/web`. Mapping per screen: `DESIGN.md` §6.7. Not for charts (TanStack Charts) or for
buttons, fields, nav, segmented control and OTP (own components in `app/ui`).

Status on `develop`: nothing is installed yet. Today's equivalents are
`app/ui/molecules/record-list.vue` / `record-row.vue` (tables),
`app/ui/organisms/kanban-board.vue` + `app/shared/vendor/dnd/` (board) and
`app/shared/vendor/richtext/RichTextEditor.vue` (Tiptap).

## Source of truth: the official llms docs

Never answer API questions from memory. Fetch the specific page.

- Index: https://vue.primeuipro.dev/llms.txt (one bullet per page, all products).
- Per-product llms pages: `/datagrid/getting-started/llms`,
  `/scheduler/getting-started/llms`, `/taskboard/getting-started/llms`,
  `/texteditor/getting-started/llms` (Gantt: find its getting-started pages in the index).
- Setup pages: `/datagrid/getting-started/setup`, `/scheduler/getting-started/setup`,
  `/taskboard/getting-started/setup`, `/texteditor/getting-started/setup`.
- Full DataGrid text: https://vue.primeuipro.dev/llms/datagrid-full.txt is about 6 MB.
  **Never fetch it whole**; look up the page URL in the index and fetch that page.
- Also read `docs/frontend-stack.md` (layering, wiring, risks) and `DESIGN.md` (tokens,
  radii, micro-interactions).

## Install and setup (DataGrid)

1. Packages: `@primeui/vue-datagrid` (ESM only, Vue >= 3.5, no PrimeVue dependency),
   `@primeui/datagrid-style`, `@primeui/license-manager`. Pin exact versions.
2. Tailwind UI parts (use these, not PrimeOne):
   `npx -y @primeui/cli add datagrid --framework vue --ui tailwind --output-dir apps/web/app/shared/vendor/datagrid/ui`
   copies the parts (alias `@ui/datagrid`). They need `tailwindcss-primeui`,
   `@primeuix/themes` and `@primeicons/vue`.
3. Styles: import `@primeui/datagrid-style` `themes/default.css` then `style.css`. With
   cascade layers use `style.layered.css` and declare
   `@layer theme, base, primeui.datagrid, components, utilities;` in
   `apps/web/app/assets/css/main.css`.
4. Licence: `registerLicense({ datagrid: '...' })` from `@primeui/license-manager`
   before mount, in `apps/web/app/plugins/primeui-license.ts`. Never in `nuxt.config.ts`
   or server code; read the key from `runtimeConfig.public`, never commit it. Without a
   key the grid shows a banner. Commercial licence (trial; https://primeui.dev/pricing):
   **the key is an open item for the product owner.**
5. Guard conflict: `apps/web/tests/unit/primevue-removal.test.ts` bans `@primeuix/themes`
   and `tailwindcss-primeui`. Adjusting it (keep banning `primevue` and
   `@primevue/nuxt-module`, allow the PrimeUI Pro deps only under `app/shared/vendor/`)
   is part of the first install.

## Repo rules

- **Wrapper:** the library and its copied parts live only in
  `apps/web/app/shared/vendor/datagrid/` (and `scheduler/`, `gantt/`, `taskboard/`,
  `texteditor/`). Views import the wrapper. Add each package to `thirdPartyUiPackages`
  in `apps/web/eslint.config.ts`, and list the wrapper in
  `apps/web/app/shared/vendor/README.md`.
- **Tokens:** map every `--p-data-grid-*` token to `DESIGN.md` §2 tokens (surface,
  `line` separators, `hover`, `selected`, `focus`, `text-primary`/`-secondary`/
  `-tertiary`); 56 px rows, 5 px control radius, 12 px box radius, 16 px body. No raw
  colours outside `tokens.css`.
- **Icons:** Keyline only. Replace every PrimeIcons usage in copied parts with the
  Keyline wrapper `app/shared/vendor/icons/`.
- **Focus:** copied parts fall under `tests/unit/a11y-focus.test.ts` /
  `tests/unit/focus-audit.test.ts`; never `outline-none` (`DESIGN.md` §11).
- **Copy:** UI strings through i18n (`apps/web/i18n/i18n.config.ts`), never hard-coded.

## DataGrid reference

Two ways to render: `DataGridUI` (ready-made grid) or composition of `DataGrid.*` parts
(see `/datagrid/getting-started/data-grid-ui` and `/datagrid/getting-started/parts`).

- **Data:** `data`, `data-key`; `dataMode` `client` | `server` | `infinite`. Server mode
  takes a `data-source` with `getRows(request)` returning `{ rows, rowCount }`; pass
  `request.signal` to the fetch and keep the source object stable (define it once, not
  inside a computed that recreates it).
- **Columns:** `field`, `format`, `dataType`, `width`, `flex`, `frozen`, `sortable`,
  `filterable`, `editable`. Any other column option: unverified, check the page.
- **Sort / filter / pagination:** `sort`, `filters`, `globalFilter`, `paginator`, `rows`,
  `rows-per-page-options`. Exact prop shapes: unverified, check the page.
- **Selection:** `selection-mode` `single` | `multiple`; `v-model:selection` holds
  `{ all, keys, ranges }`; `checkbox-selection`.
- **Editing:** `editable` + `editingPlugin()`; `cell-edit` event (carries the edit
  origin); `validate` / `validateRow`.
- **Look:** `rowHeight`, `density`, `stripedRows`, `showGridlines`.
- **Slots:** `cell-<field>` with `{ value, formatted, item, index, field }`; `row`.
- **States and a11y:** `loading`; always `aria-label`; the grid is a single tab stop
  with arrow keys inside.
- **Reactivity:** hold rows in a `shallowRef` and replace the array to update.
- **Persisted layout:** `state-key` / `v-model:column-state`.
- **Unverified, check the page before use:** empty-state API, full keyboard map,
  `pt` / unstyled details, export, grouping (needed for the task list grouped by
  status), row expansion.

Canonical snippets (from the docs):

```vue
<DataGridUI :data="products" data-key="id" :columns="columns" aria-label="Products" paginator filterable />
```

```vue
<DataGridUI v-model:data="products" data-key="id" :columns="columns" aria-label="Products" editable @cell-edit="saveEdit" />
```

```ts
const validate: DataGridValidator<Product> = (value, _row, field) => (field === 'price' && Number(value) < 0 ? 'The price cannot be below zero' : null);
```

```ts
const source: DataGridDataSource<Product> = { async getRows(request) { const response = await fetch(`/api/products?start=${request.start}&end=${request.end}`, { signal: request.signal }); return response.json(); } };
```

## Integration in this repo (sketches)

State layering is in `docs/frontend-stack.md` §3: Query for server state, DB for
normalised collections/joins/optimistic writes, Store for UI state.

- **Client mode:** feed `data` from a TanStack Query result or a TanStack DB
  `useLiveQuery` through a `computed` / `shallowRef`; never copy rows into a store.
- **Edits:** handle `cell-edit` by calling a collection `update` (optimistic, rolls back
  when the `onUpdate` handler throws) or an oRPC `mutationOptions` mutation with an
  optimistic update and invalidation of the procedure `.key()`.
- **Server mode:** `getRows(request)` calls the oRPC client from
  `app/shared/vendor/orpc/` with `request.signal`, mapping start/end, sort and filters to
  the procedure input; return `{ rows, rowCount }`. The backend procedure must support
  paging (check `@crm/contract`).

```ts
// Sketch: procedure name and input shape are placeholders
const source: DataGridDataSource<IncomeRow> = {
  async getRows(request) {
    const page = await callFinance.listIncomes(
      { start: request.start, end: request.end },
      { signal: request.signal },
    );
    return { rows: page.rows, rowCount: page.total };
  },
};
```

## Other families

| Family | Use in CRM-HOME | Docs | npm package |
| --- | --- | --- | --- |
| Scheduler | Calendar view of tasks and timer entries | https://vue.primeuipro.dev/scheduler | unverified, check setup page |
| Gantt | Tasks Timeline view | https://vue.primeuipro.dev/gantt | unverified |
| Task Board | Tasks Board view (keeps keyboard moves and announcements of `kanban-board.vue`) | https://vue.primeuipro.dev/taskboard | unverified |
| Text Editor | Task description, Activity comments (replaces Tiptap; stored HTML must still load) | https://vue.primeuipro.dev/texteditor | unverified |

Each one: its own wrapper folder, its own licence entry (check the licence-manager key
name on its setup page), same token, icon and focus rules.

## Checklist before done

- [ ] Imported only through `app/shared/vendor/<family>/`; ESLint list updated.
- [ ] `aria-label` on every grid; keyboard works (single tab stop, arrows).
- [ ] Keyline icons only; no PrimeIcons left in copied parts.
- [ ] `--p-*` tokens mapped to `DESIGN.md` §2; radii and row heights per §4.
- [ ] Micro-interactions per `DESIGN.md` §7.2 (hover, press, focus-visible, row
      reorder, drag feel, `prefers-reduced-motion`), following `emil-design-eng`.
- [ ] Empty, loading and error states designed and rendered.
- [ ] Licence registered in `app/plugins/primeui-license.ts`; no key in the repo.
- [ ] Every API detail used was checked on its docs page.
