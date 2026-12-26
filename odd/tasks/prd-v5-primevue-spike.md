# PRD-v5 §10.4 blocking spike (+ the hairline decision)

Answers the question `docs/PRD-v5.md:372` calls blocking: does the `aura-compat`
preset built in commit `265ca29` reach the density and the style of `DESIGN.md`,
or does D-v5-1's alternative apply (unstyled + Tailwind pass-through, per
component)? Nothing of §10.5 (screen migration) starts before this verdict.

Branch: `develop`. The spike produces evidence and a verdict, not screens.

## Specs

S1. The eight components `docs/PRD-v5.md:375` names are rendered with the
project's own preset, in light and dark, across the 7 palettes where the
component's colour comes from a token: `Button`, `InputText`, `Select`,
`DatePicker`, `DataTable`, `Drawer`, `Popover`, `Toast`. Every import goes
through `app/shared/vendor/primevue/` (D-v5-2); a direct `primevue/*` import is
a failure of the spike, not a workaround.

S2. Each component is compared against the `DESIGN.md` rules that apply to it,
measured and not eyeballed: control height 32 px, radii 6/8/10/12,
no 1 px region borders (§4), the canonical focus ring
`outline: 2px solid var(--focus); outline-offset: 2px` (§2.4), and the type
scale of §3. The report states, per component, whether the preset reaches it,
reaches it with preset-level tokens, or needs pass-through.

S3. Initial JS of the route is measured gzipped against the 180 kB budget of
`docs/PRD-v5.md:378`. `/tasks` does not exist yet, so the measurement is taken
on a route that imports the eight components and states exactly what it
includes. The number is reported with its method; a number without its method
is not evidence.

S4. `InputOtp` is verified with codes that begin with `0`
(`docs/PRD-v5.md:379`): `012345` and `000000` keep their leading zeros through
input, model and submit. The app's current OTP input is the vendored Zag
wrapper, so the check states whether PrimeVue's `InputOtp` would replace it or
not.

S5. The verdict is one of: the preset holds (D-v5-1 as written), the preset
holds except for a named list of components that need pass-through, or the
preset does not hold. A verdict without per-component evidence is not a verdict.

S6. `--rule` carries enough contrast for a boundary that is the only boundary:
≥ 3:1 against the surface it sits on, in the 14 palette × theme combinations
(WCAG 1.4.11). The owner chose raising its alpha over removing the hairline.
`tests/e2e/contrast.spec.ts` currently reports `rule` as a non-blocking
advisory; it asserts it after this change. `--error-fill` is a chip background,
not a boundary, and stays advisory.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S6 | worker | f1ceae2 |
| T2 | S1, S2, S3, S4, S5 | worker | veredicto en L7 |
| T3a | L7 | worker | e11c698 |
| T3b | L7 | worker | f90cb38 |
| T4 | L7, L8 | worker | 415234a |

T1 — Raise `--rule` until it passes 3:1 in all 14 combinations, measured in a
real engine, and turn the probe's advisory into an assertion.

T2 — The spike itself: render, measure, compare, verdict.

T3 — Write the preset token changes L7 names, and the two pass-through rules,
so the next screen starts from a preset that matches `DESIGN.md`.

T4 — The PrimeVue skill the owner asked for, carrying this verdict.

## Log

L1 (user, verbatim): "Si agrega el make db-migrate" … "Bien, sigamos, cual es el
siguiente paso?" — the owner chose the §10.4 spike over the backend of §12,
TanStack Query, and closing debt.

L2 (user decision, hairlines): asked to choose between raising `--rule`'s alpha,
removing the hairline in favour of surface and shadow, or documenting the
exception, the owner chose **raising the alpha**, accepting that the system
reads less subtle.

L3 (context): the preset is hand-written at
`apps/web/app/shared/vendor/primevue/preset.ts` and references `var(--…)` of
`tokens.css`, so it follows theme and palette with no regeneration
(`odd/tasks/prd-v5-ui-foundation.md`, L14). Its `surface` scale is mapped onto
the DESIGN.md tokens by a judgement call documented in the preset, and T6's
contrast audit did not cover PrimeVue's own components (L15) — this spike is
where that gap gets looked at.

L12 (T3 split): T3 as one unit stalled after a single edit — eleven token
changes across three tiers plus standing up a browser harness, with the spike's
page deleted and `app/pages/` forbidden, so every measurement needs the
component mounted inside the running app's Vue context. Split by preset tier:
T3a semantic, T3b components. Each half measured on its own.

L13 (T3a evidence): commit `e11c698`. Measured 39 px → 32.00 px on Button,
InputText, Select and DatePicker in the 14 combinations; option rows 37 → 36;
inputs borderless on `fill`; select overlay and date-picker panel 8 → 12 px.
Two parent decisions over the worker's delivery:
- **`surface.600` reverted to `var(--rule)`.** Moving it to the text colour
  also fixed the secondary button, but it feeds 24 Aura consumers and two
  regressed: the secondary button's active state became an inverted block and
  the toggle switch's hovered and disabled track turned near-white in dark.
  The component tier fixes the button alone. Verified in the browser **after**
  the revert (the worker had measured with both changes): the label resolves to
  `var(--text-primary)` and the ring to `var(--focus)`.
- **The failing colour test was widened, not weakened.** `transparent` is
  admitted because a border that is not drawn has no colour to follow the theme
  or the palette; a second test pins that exception to borders so it cannot
  smuggle a literal into a surface or a text.
The finding worth keeping: **a semantic token named after a component never
reaches it** — the component's stylesheet is injected after the semantic one,
at the same layer and specificity. And Aura does not always read what the token
name suggests: the overlay radius comes from `overlay.<kind>.borderRadius`, not
`content.borderRadius`.

L14 (T3b evidence): commit `f90cb38`. Toast detail 1.06 → 7.39:1 light and
1.14 → 6.54:1 dark, on the app's surface with no border and `--shadow-lg`;
table rows 46 → 36 px with the rule under the header only and the ring at
offset 2; the date picker stops reading as two boxes (its dropdown background
had to move too, beyond the two values L7 named); the ghost label leaves the
brand green.

Parent decision: the worker delivered the two radii as a **barrel wrapper** —
130 lines of `defineComponent` forwarding props, slots and the instance through
a `Proxy`, in the one door the whole app imports PrimeVue through. Replaced by
PrimeVue's own **global pass-through**, loaded with the module's `importPT`
exactly like the theme, so the drawer's per-position function stays a function
instead of being serialised into `runtimeConfig.public`. Verified in the
running app: `$primevue.config.pt` carries both entries and the drawer function
returns the right corners. The test pins the mechanism, not the object: a table
mounted with the pass-through comes out with the radius.

L11 (T4 evidence): commit `415234a`, `.pi/skills/primevue/SKILL.md`, in the
shape of the repo's own `.pi/skills/orpc` and `nitro`. It states the L7 verdict
as the specification and `preset.ts` as the state of truth, so T3's changes
cannot make it stale. No `AGENTS.md` entry: this repo does not list `.pi/skills`
there — the registry (`.atl/skill-registry.md`, git-ignored) scans the folder.
Upstream was consulted at `https://primevue.dev/llms/llms-full.txt` (2.3 M
characters, deliberately not copied into the repo) for styled mode,
`definePreset`, the pass-through API, `ptOptions`, the locale API, Toast
positions and InputOtp.

L7 (T2 verdict, S5): **the preset holds except for two components that need
pass-through.** D-v5-1 as written survives — the unstyled + Tailwind
alternative is not needed. Measured in Chromium against the eight components,
in both themes and the 7 palettes, all imported through the vendor barrel
(D-v5-2 holds, no direct `primevue/*`).

Preset-level token changes are enough for Button, InputText, Select,
DatePicker, Popover and Toast, plus the Drawer's border and the DataTable's
padding, border and focus ring. **Pass-through is needed only for the 12 px
radius of `Drawer` and `DataTable`**, which Aura has no token for.

What the preset gets wrong today, measured, not judged:
- Density: every control is **39 px**, not 32. The preset never sets
  `formField.paddingY`, which `docs/PRD-v5.md` §10.3 requires. Table rows 46 px,
  options 37 px.
- Borders: every control and overlay paints a 1 px `rule`, against §4; the
  inputs should sit on `fill` with no border.
- **The secondary button's label measures 3.07–4.35:1 in all 14 combinations**
  and its focus ring is not `var(--focus)`. Both come from Aura reading them
  out of `surface.600`, which the preset maps to `var(--rule)`. This is exactly
  the surface-scale judgement call L3 flagged, and it is wrong.
- The toast is PrimeVue's own greens (`#16a34a`, `#f0fdf4`), not our tokens,
  sits top-right where §10.1 wants bottom-right, and **its detail line measures
  1.00:1 — invisible — in both themes**.
- Overlays are 8 px where §4 asks 12; drawer, popover and toast text inherit
  the page's 16 px against the §3 chrome scale.

What already matches: the canonical focus ring (`2px solid var(--focus)` at
offset 2) on every component except the secondary button and the table, 14 px
type on the controls, 8 px control radii, 6 px option radii, and every contrast
pair except the two named above.

The fixes are proven, not asserted: with `--p-form-field-padding-y: 4.5px` the
controls measure exactly 32.00 px, with a transparent border on `fill` the
inputs lose the hairline, with `datatable.bodyCell.padding: 7px 1rem` the rows
measure 36 px, and with `button.secondary.color: var(--text-primary)` the label
reads.

L8 (T2, S3 — the bundle budget cannot decide anything yet): measured on a
production `nuxt build`, walking the static import graph of the emitted chunks
and gzipping at level 9. The **app shell alone is 197.9 kB gzip**, already
17.9 kB over §10.4's 180 kB budget before a single component loads. The spike
route is 336.4 kB (the eight components cost +118.9 kB over the shell) and
today's hand-written `/tasks` is 357.2 kB — so the PrimeVue route is **20.8 kB
lighter than the screen it would replace**. The comparison §10.4 asks for is not
like-for-like and the budget has to be re-based on the shell before it can
block anything. Owner decision, not the spike's.

L9 (T2, S4 — InputOtp): leading zeros survive. `012345` and `000000` keep their
zeros through input, model and submit, including paste and the browser's
one-time-code autofill. One real defect found: the component selects the cell
1 ms after the click (`setTimeout(select, 1)`), so a keystroke inside that
window replaces the digit just typed. It would **not** be a drop-in replacement
for `app/shared/vendor/otp-input/`: PrimeVue renders six bare inputs with no
`aria-label`, no `role`, no `autocomplete` and no `maxlength`, while the
vendored wrapper also validates with the `@crm/contract` `OtpDigits` schema and
wires the test hooks. The migration shape is PrimeVue's InputOtp behind a thin
app atom that keeps the contract validation and the aria wiring. The cells also
go from 48 px to 32 px, so the login screen changes.

L10 (T2 carry-overs): the spike page was scaffolding and is deleted; the suite
is back to 249/249. Two things the spike could not do and that the next screen
will hit: a new screen needs a row in `app/router/routes.ts` and a view in
`app/ui/views/` (`app/router.options.ts` ignores scanned pages, so a file under
`app/pages/` is not routable and `tests/unit/structure.test.ts` forbids the
folder), and `useToast` cannot be exported from the vendor barrel because
`tests/unit/primevue-theme.test.ts` only allows PascalCase names — the first
screen with a toast needs an app-level wrapper or a widened barrel rule.

L5 (T1 evidence): commit `f1ceae2`. RED observed — 84 blocking pairs at
1.18–1.38. Both themes go to 44 %, measured as the floor: 43 % still fails
(2.95:1 light, 2.97:1 dark) and 44 % leaves the worst pair at 3.02:1
(tokyo light `selected`, nord dark `fill`). No palette overrides `--rule`.
`lint`, `typecheck` at exit 0; the e2e probe goes exit 1 → exit 0.
`DESIGN.md` §2.1 updated with the measurement.

L6 (T1 visual judgement, follow-up): at 44 % the line reads correctly where it
is the only separation (legal card, OTP cells, inputs — none of them carry a
shadow). Where a block carries **both** the hairline and a shadow
(`ui/molecules/palette-swatch.vue`, and the cards of the spike route) the two
cues stack, the shadow stops registering and the block reads as an outlined
box — the "caja gris alrededor de cada bloque" `DESIGN.md` §4 rejects. The rule
is now written in §2.1; applying it to the components that double up is a
follow-up, deliberately not done inside T1.

L4 (known): PrimeVue's built-in locale is still English ("Choose Date",
"Page {page}"), which `DatePicker` and `DataTable` will show. It is not a
reason to fail the spike; it is a task for whoever brings the first components
into a screen.
