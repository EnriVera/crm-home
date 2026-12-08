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
| T1 | S6 | worker | |
| T2 | S1, S2, S3, S4, S5 | worker | |

T1 — Raise `--rule` until it passes 3:1 in all 14 combinations, measured in a
real engine, and turn the probe's advisory into an assertion.

T2 — The spike itself: render, measure, compare, verdict.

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

L4 (known): PrimeVue's built-in locale is still English ("Choose Date",
"Page {page}"), which `DatePicker` and `DataTable` will show. It is not a
reason to fail the spike; it is a task for whoever brings the first components
into a screen.
