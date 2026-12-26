---
name: primevue
description: "Trigger: primevue, PrimeVue, primevue/*, @primevue/nuxt-module, @primeuix/themes, definePreset, aura-compat, preset, pass-through, pt, ptOptions, DataTable, Drawer, Popover, Toast, InputOtp, vendor barrel. PrimeVue 5 in the CRM-Home frontend (apps/web): how to import a component, how to style it through the preset, and when pass-through is the right answer."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.0"
---

# PrimeVue (CRM-Home)

PrimeVue 5 is the component library of `apps/web` (PRD-v5 §10). It enters the
app through one door (`apps/web/app/shared/vendor/primevue/`) and it is styled
by one file (`apps/web/app/shared/vendor/primevue/preset.ts`), whose tokens
point at `apps/web/app/assets/css/tokens.css`. The full upstream documentation
is <https://primevue.dev/llms/llms-full.txt>; read it for the API, use this
file for the CRM-Home conventions.

## Activation Contract

Activate when adding a PrimeVue component to a screen, when a component is
missing from the vendor barrel, when a control does not reach the density of
`DESIGN.md` §4, when deciding between a preset token and pass-through, or when
debugging a PrimeVue theme, locale, toast or licence problem.

## Verdict — D-v5-1 holds

The blocking spike of PRD-v5 §10.4 measured the eight components in Chromium,
in both themes and the 7 palettes, all imported through the vendor barrel. Its
verdict (`odd/tasks/prd-v5-primevue-spike.md`, L7):

- **The preset holds.** Styled mode over `aura-compat` with a hand-written
  preset; the unstyled + Tailwind alternative of D-v5-1 is not needed.
- **Preset-level token changes are enough** for Button, InputText, Select,
  DatePicker, Popover and Toast, plus the Drawer's border and the DataTable's
  padding, border and focus ring.
- **Pass-through is needed for exactly two things**: the 12 px radius of
  `Drawer` and `DataTable`, which Aura has no token for.

The theme is styled mode: a base plus a preset of design tokens in three
tiers — primitive, semantic, component. The preset is built with
`definePreset(AuraCompat, { … })` from `@primeuix/themes`, so a token is
overridden by name and never by editing generated CSS. Upstream's rule of
thumb: primitives carry the colour palette, semantics carry the common
elements (focus ring, primary, surfaces), and component tokens are only for
customising one component.

Treat the verdict as the specification. The numbers the spike measured belong
to the log entry; the current values live in the preset file. Read
`apps/web/app/shared/vendor/primevue/preset.ts` before you style anything: it
is the state of truth, and it changes.

The spike's page was scaffolding and was deleted: no screen renders a PrimeVue
component yet. The first screen that brings one in starts the migration of
PRD-v5 §10.5 (Login → Config → Clientes → Tareas → Tiempo → Finanzas →
Dashboard), and PRD-v5 §10.2 turns the atoms and the molecules into thin
wrappers over PrimeVue (today `apps/web/app/ui/` holds `molecules/`,
`organisms/`, `templates/` and `views/`).

## Hard Rules

1. **Import every component from the vendor barrel**, never from `primevue/*`.
   `import { Button } from "~/shared/vendor/primevue";` — D-v5-2. The eslint
   guard in `apps/web/eslint.config.ts` (`no-restricted-imports`) blocks
   `primevue/*`, `@primevue/*` and `@primeuix/*` in every `.ts`/`.vue` file
   under `apps/web/app/` outside `apps/web/app/shared/vendor/**`;
   `apps/web/app/domain/` may not import them at all.
   The one exception is `!@primevue/nuxt-module`, the module the build config
   needs. Reason: the library enters through a wrapper, so it can be swapped
   per component (PRD-v4 §11.4).

2. **A component that is not in the barrel yet is added to the barrel**, as
   `export { default as X } from "primevue/x";` in
   `apps/web/app/shared/vendor/primevue/index.ts`. The name must be
   PascalCase: `apps/web/tests/unit/primevue-theme.test.ts` asserts that every
   export of the barrel matches `/^[A-Z]/`. A **composable cannot live there**
   — `useToast` is lowercase, so the barrel would fail that test. Put it in a
   sibling file of the same folder
   (`apps/web/app/shared/vendor/primevue/use-toast.ts`), export it from there
   and import it from that path, or widen the barrel rule in the test on
   purpose. Do not import `primevue/usetoast` from a screen to dodge this
   (L10).

3. **Style through the preset.** A colour, a radius, a density or a focus ring
   is a token in `apps/web/app/shared/vendor/primevue/preset.ts`, and the token
   points at a variable of `apps/web/app/assets/css/tokens.css`. Never a raw
   hex, never a Tailwind palette colour (`bg-green-500`, `text-slate-600`),
   never a `style` attribute on a PrimeVue component. Reason: the theme
   (`.dark` on `<html>`) and the palette (`data-palette` on `<html>`) are
   applied by `tokens.css` alone (DESIGN.md §5); a value that does not come
   from a token cannot follow them. The Tailwind utilities that *are* tokens
   (`bg-surface`, `bg-fill`, `text-text-2`, `border-rule`, `rounded-xl`) are
   mapped in the `@theme` block of `apps/web/app/assets/css/main.css`; the
   `p-*` utilities of `tailwindcss-primeui` are bound to the preset.

4. **Density is a token, not a coincidence.** `DESIGN.md` §4: control
   (button, input) 32 px, small 26 px, nav item 32 px, dense list row 36 px,
   group header 32 px, timesheet row 40 px, two-line entity row 52–56 px, top
   bar 44 px. PRD-v5 §10.3 asks the preset to set `formField.paddingY` /
   `paddingX` and `list.option.padding` for exactly this; without them the
   controls render at Aura's own height (the spike measured 39 px, and table
   rows 46 px, before the preset set them). Check the preset before you
   measure anything, and never reach for a height utility on the call site.

5. **No hairline on a control.** `DESIGN.md` §4 separates surfaces with
   space, then background, then a soft shadow; a 1 px `rule` is the
   exception, not the default. The inputs sit on `fill` with no border, and
   the focus ring is what distinguishes them. The spike found every control
   and overlay painting a 1 px `rule`, which §4 rejects. The `rule` alpha is
   44 % (`DESIGN.md` §2.1) because it is the only boundary of some controls;
   a block that already carries a shadow must not also carry the line
   (`DESIGN.md` §2.1).

6. **Radii are fixed** (`DESIGN.md` §4): 6 px chips, kbd, checkbox, cells;
   8 px buttons, inputs, nav items, hovered rows; 10 px cards; 12 px zones,
   tables, panels, popovers, menus, command palette, modals and drawer (open
   side corners only); 9999 px avatars and dots. The preset maps Aura's
   `borderRadius` scale onto `--radius-sm/md/lg/xl` of `tokens.css`.

7. **The focus ring is canonical**: `outline: 2px solid var(--focus);
   outline-offset: 2px` (`DESIGN.md` §2.4). Never `outline: none` without an
   equivalent. The preset carries it in `semantic.focusRing` and
   `semantic.formField.focusRing`; the spike found every component with the
   canonical ring except the secondary button and the table.

8. **Pass-through is the last resort, and the spike found only two legitimate
   uses**: the 12 px radius of `Drawer` and `DataTable`, which Aura exposes
   no token for. Everything else — colour, density, a radius a token already
   covers — belongs in the preset. Upstream is explicit: "Overriding the
   PrimeVue components using style classes is not a best practice and should
   be the last resort, design tokens are the suggested approach". A pass-through
   that duplicates what the preset should hold is a bug report against
   `preset.ts`, not a solution.

   The pass-through API is the `pt` prop of a component: an object whose keys
   are the DOM sections of that component (each component's upstream page
   lists them), and whose values are a class, a style object or a function.
   `ptOptions` (`mergeSections`, `mergeProps`) decides how what you pass
   merges with the component's own sections; the defaults are
   `mergeSections: true` and `mergeProps: false`. A global `pt` also exists
   in the plugin configuration (the module's `importPT` option points at a
   file for it); this repo uses neither, so a pass-through is per component.

9. **The theme reaches the module through `importTheme`**, never through
   `options.theme` (`apps/web/nuxt.config.ts`). The module copies its own
   options into `runtimeConfig.public`
   (`node_modules/@primevue/nuxt-module/dist/module.mjs`), so an inline
   preset in the config would be serialised into the client payload. The
   preset is hand-written (S7 won over the "generated, never hand-edited"
   wording of PRD-v5 §10.1) and lives inside the eslint-exempt vendor folder
   so it may import `@primeuix/themes`.

10. **The cascade order lives in `main.css`**, not only in the preset:
    `@layer theme, base, components, primevue, utilities;`. S7's
    `cssLayer.order` ("theme, base, primevue, utilities") omits Tailwind v4's
    `components` layer and Tailwind v4 emits no layer-order statement, so the
    order alone is inert. Consequence worth knowing: a Tailwind utility on a
    PrimeVue component wins over the component's own style without
    `!important`.

## Decision Gates

| Need | Action |
| --- | --- |
| Use a component | Import it from `~/shared/vendor/primevue`; add it to the barrel first if it is missing (PascalCase only). |
| Change a colour, a density or a radius | Edit the preset (`apps/web/app/shared/vendor/primevue/preset.ts`), pointing at `tokens.css`. Never the call site. |
| The preset has no token for it | Check the upstream component page for its pass-through sections; use the component's `pt` prop only when no token exists (the spike: two cases). |
| Measure a change | Measure in a real browser. `apps/web/tests/e2e/contrast.spec.ts` loads only `tokens.css` (no PrimeVue theme), so it does not cover PrimeVue's own components. |
| Add a screen | A row in `apps/web/app/router/routes.ts` and a view in `apps/web/app/ui/views/`. `apps/web/app/router.options.ts` ignores scanned pages and `apps/web/tests/unit/structure.test.ts` forbids `apps/web/app/pages/`. |
| Change the preset | `apps/web/tests/unit/primevue-theme.test.ts` must stay green: every `var(--…)` the preset names is declared in `tokens.css`, and the brand tokens are exactly `var(--…)`. |
| Bundle size | The 180 kB budget of PRD-v5 §10.4 cannot decide anything yet (see Traps). |

## Execution Steps — putting a component on a screen

1. **Check the barrel**: `apps/web/app/shared/vendor/primevue/index.ts`. If
   the component is missing, add the export there (rule 2).
2. **Import it** from `~/shared/vendor/primevue` in the molecule, organism or
   view that needs it (`apps/web/app/ui/`).
3. **Read the preset** and find the token that governs what you need (the
   component's own tokens live under `components`, the shared ones under
   `semantic`). If the behaviour you need has no token, add it to the preset.
4. **Render it and measure it** against `DESIGN.md` §4: the control height,
   the radius, the border (none), the focus ring, the type size. A control that
   is 39 px tall or that paints a 1 px box is a preset bug, not a screen bug.
5. **Only then** consider pass-through, and only for what no token expresses.

## Traps

- **The locale is English.** PrimeVue's built-in locale is still English
  ("Choose Date", "Page {page}"), which `DatePicker` and `DataTable` will
  show; the app is Spanish-only (`i18n` locales `es`). It is a known open
  task for the screen that brings the first components in, not a reason to
  fail. The strings come from PrimeVue's locale API, configured at setup; in
  this repo the place is `primevue.options.locale` in
  `apps/web/nuxt.config.ts`, and it travels through `runtimeConfig.public`, so
  it must stay serialisable (plain data, no functions).
- **The toast.** PRD-v5 §10.1 wants a single toast surface at the
  bottom-right; PrimeVue's default is `top-right`, so the position has to be
  set: `<Toast position="bottom-right" />` (the valid positions are
  `top-left`, `top-center`, `top-right`, `bottom-left`, `bottom-center`,
  `bottom-right`, `center`). Its severity colours are PrimeVue's own greens
  (`#16a34a`, `#f0fdf4`), not our tokens, and the spike measured its detail
  line at 1.00:1 — invisible — in both themes. The fix belongs to the preset.
  The `ToastService` is installed by the module (it is derived from the Toast
  component's `use` entry in `@primevue/metadata`), so `useToast()` works
  without extra wiring; only its *export* is blocked by the barrel rule.
- **The `surface` scale is a judgement call.** The preset maps Aura's
  `surface` scale onto the DESIGN.md tokens (0 → surface, 50 → zone,
  100 → fill, 200/300/600 → rule, 400/500 → text-secondary, 700/800 → sidebar,
  900/950 → background). The spike proved that mapping wrong at 600: Aura
  reads the secondary button's label and its focus ring out of `surface.600`,
  which was `var(--rule)`, and the label measured 3.07–4.35:1 in all 14
  palette × theme combinations. Re-measure after any change to that map.
- **The licence key.** PrimeVue needs a PrimeUI licence key; the module reads
  it from `runtimeConfig.public.PRIMEUI_LICENSE` (environment:
  `NUXT_PUBLIC_PRIMEUI_LICENSE`), declared empty in `apps/web/nuxt.config.ts`
  so it is never committed. When the key cannot be verified, PrimeVue paints an
  "Invalid PrimeUI License" banner in the bottom-right corner of the page
  (`@primevue/core/license/licenseBanner`), outside the app's own styles.
- **`InputOtp` is not a drop-in replacement.** Leading zeros survive:
  `012345` and `000000` keep their zeros through input, model and submit,
  including paste and the browser's one-time-code autofill. But the component
  selects the cell 1 ms after the click, so a keystroke in that window
  replaces the digit just typed; it renders bare inputs with no `aria-label`,
  no `role`, no `autocomplete` and no `maxlength`; and its cells go from 48 px
  to 32 px, so the login screen changes. The vendored Zag wrapper
  (`apps/web/app/shared/vendor/otp-input/`, see `.pi/skills/zag/SKILL.md`)
  validates with the `@crm/contract` `OtpDigits` schema and wires the test
  hooks. The migration shape is PrimeVue's `InputOtp` behind a thin app atom
  that keeps the contract validation and the aria wiring.
- **The bundle budget cannot block anything yet.** The spike measured the app
  shell alone at 197.9 kB gzip — already over §10.4's 180 kB before a single
  component loads — and the eight components at +118.9 kB over the shell,
  while today's hand-written `/tasks` is heavier than the PrimeVue route by
  20.8 kB. Re-basing the budget on the shell is an owner decision.

## Output Contract

- Every PrimeVue component comes from `~/shared/vendor/primevue`; the barrel
  exports PascalCase names only.
- Every colour, radius, density and focus ring of a PrimeVue component comes
  from `apps/web/app/shared/vendor/primevue/preset.ts`, whose values are
  `var(--…)` of `apps/web/app/assets/css/tokens.css`.
- A component that cannot be expressed by a token uses the `pt` prop of that
  component only — and only where Aura has no token (the two radii of the
  verdict).
- The route of a new screen is a row of `apps/web/app/router/routes.ts`; no
  file under `apps/web/app/pages/`.
- `apps/web/tests/unit/primevue-theme.test.ts` stays green.

## References

- `apps/web/app/shared/vendor/primevue/preset.ts` — the theme of the app.
- `apps/web/app/shared/vendor/primevue/index.ts` — the barrel.
- `apps/web/app/assets/css/tokens.css` — the only source of colour, shape and
  elevation (`DESIGN.md` §2).
- `apps/web/app/assets/css/main.css` — the cascade layer order and the
  Tailwind mapping of the tokens.
- `apps/web/eslint.config.ts` — the import guards.
- `apps/web/tests/unit/primevue-theme.test.ts` — the preset and barrel rules.
- `apps/web/tests/e2e/contrast.spec.ts` — the contrast probe.
- `DESIGN.md` §2 (tokens), §3 (type), §4 (spacing, shape, elevation) — the
  contract the components must reach.
- `docs/PRD-v5.md` §6 (D-v5-1, D-v5-2), §10.1–§10.4 — the decisions, the
  stack and the spike.
- `odd/tasks/prd-v5-primevue-spike.md` — the spike and its verdict (L7, L8,
  L9, L10).
- <https://primevue.dev/llms/llms-full.txt> — the upstream documentation
  (theming, `definePreset`, pass-through, `ptOptions`, locale, components).
