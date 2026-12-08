# PRD-v5 UI foundation (packages → config → login → sidebar → settings)

Applies `docs/PRD-v5.md` §10 (PrimeVue 5 stack) and the root `DESIGN.md` visual
system v2 to `apps/web` (Nuxt 4 + Vue 3.5), in the order the user asked for.
Branch: `develop`. Backend (`apps/api`, migrations, SSE) is out of scope here.

## Specs

S1. User-requested order, verbatim: "Me gustaria que primero se agregen/eliminen
los paquetes que se usan o no se usan mas, luego las configuraciones iniciales,
luego la mejora estetica del login, luego del laterla izquiero, luego la
configuracion". Each step lands as its own work-unit commit, in this order.

S2. Dead dependencies in `apps/web/package.json` are removed. A dependency is
dead when no file under `apps/web/app/`, `apps/web/i18n/`, `apps/web/tests/` or
`apps/web/*.ts` imports it. Verified dead today: `@unovis/vue`, `vee-validate`,
`@vee-validate/zod`, `@zag-js/date-picker`, `@zag-js/vue`, `@zag-js/pin-input`,
`class-variance-authority`, `clsx`, `tailwind-merge`, `tailwindcss-animate`,
`splitpanes`. `eslint.config.ts` restriction groups naming removed packages are
cleaned in the same commit.

S3. PRD-v5 §10.1 packages required by steps 2–5 are added and no others, so the
step that removes dead dependencies does not create new ones: `primevue`,
`@primeuix/themes`, `@primevue/nuxt-module`, `tailwindcss-primeui`,
`@iconify/vue`, `@fontsource-variable/inter`, plus the build-time Iconify
collection `@iconify-json/keyline-icons` that S11 vendors from (devDependency,
never shipped). `primeicons` is NOT installed
(`docs/PRD-v5.md:337`, `DESIGN.md:219-225`). Packages for later phases
(`chart.js`, `idb-keyval`, `@tanstack/query-persist-client-core`, `tinykeys`,
`@vite-pwa/nuxt`) are NOT installed by this feature.

S4. `@tanstack/vue-query` and `@orpc/tanstack-query` are already declared and
unused. PRD-v5 D-v5-3 makes TanStack Query mandatory, so they are KEPT, not
removed as dead.

S5. PrimeVue 5 runs under the PrimeUI Community license. The license key is read
from `runtimeConfig.public` (`NUXT_PUBLIC_PRIMEUI_LICENSE`) and is never
committed. Eligibility (<5 devs, <10 employees, <$1M revenue, <$3M outside
funding, not public-sector/educational) is the owner's declaration; registering
and renewing the key is the owner's action, not this feature's.

S6. PrimeVue is installed via `@primevue/nuxt-module` with `autoImport: false`;
every component is re-exported from `app/shared/vendor/primevue/` and
`eslint.config.ts` blocks direct `primevue/*` imports outside that folder
(`docs/PRD-v5.md:344-346`, D-v5-2, DESIGN.md:257).

S7. Theme config follows `docs/PRD-v5.md:345-347`: preset built with
`definePreset` over `aura-compat` (14 px base), `theme.options.darkModeSelector:
'.dark'`, and `cssLayer: { name: 'primevue', order: 'theme, base, primevue,
utilities' }`. The preset references CSS variables (`var(--…)`) so theme and
palette switch without regenerating it (`DESIGN.md:189`).

S8. `tokens.css` is rewritten to the `DESIGN.md` §2 semantic set in OKLCH:
`background, sidebar, zone, surface, fill, hover, selected, text-primary,
text-secondary, primary, primary-hover, primary-foreground, primary-subtle,
primary-text, focus, error, error-fill, warning, rule` (`DESIGN.md:59-81`), plus
`shadow-sm|md|lg` light and dark (`DESIGN.md:83-89`) and radii 6/8/10/12/9999
(`DESIGN.md:164`).

S9. The 7 palettes (Neutro, Nord, Catppuccin, Gruvbox, Solarized, Tokyo Night,
One) are defined as `:root[data-palette="<id>"]` and
`:root[data-palette="<id>"].dark`, with `zone/fill/hover` derived via
`color-mix(in oklch, …)` (`DESIGN.md:91-114`). Tailwind gets
`@custom-variant dark` so `dark:` follows the `.dark` class, which `main.css`
lacks today.

S10. Typography switches from Roboto to Inter via `@fontsource-variable/inter`,
no CDN (`DESIGN.md:133`). Scale 11·12·13·14·15·16·18·20·24·32, body line-height
1.45–1.6, tracking −0.006em / −0.02em, weights 400/500/600/700, `tabular-nums`
for identifiers and amounts.

S11. Icons move from `@phosphor-icons/vue` to Keyline Icons, vendored under
`app/shared/vendor/icons/` and registered with `addCollection` of `@iconify/vue`,
with no runtime calls to the Iconify API (`DESIGN.md:219-225`). The 39 icons
currently re-exported keep their export names so consumers do not change.
`@phosphor-icons/vue` and `@fontsource/roboto` are removed only in the commit
that replaces them, never before.

S12. An anti-FOUC inline script in `app.head` applies the stored theme and
palette before first paint (`DESIGN.md:186-188`). Public pages (login, OTP,
legal) follow `prefers-color-scheme` and the Neutro palette
(`DESIGN.md:182`).

S13. Login aesthetics: `app/layouts/auth.vue`, `app/ui/views/login.vue` and
`app/ui/views/login-verification.vue` adopt the v2 system — Inter, no 1 px
region borders (space → background change → soft shadow, `DESIGN.md:152-168`),
button/input height 32 px, radii from S8, canonical focus ring
`outline: 2px solid var(--focus); outline-offset: 2px` (`DESIGN.md:116-129`),
one primary action per screen. Behavior is unchanged: the existing tests
`apps/web/tests/unit/login.test.ts` and `otp-input.test.ts` keep passing without
being weakened.

S14. Left sidebar follows `docs/DESIGN.md:183-215` and `DESIGN.md:201-205`:
width 232 px, resizable 200–320 px, `[` collapses to 56 px icons-only with
`aria-label`, group titles in `text-secondary` 12 px, nav item height 32 px,
active item = `selected` background with `primary-text` and `aria-current="page"`
(not a green background, `DESIGN.md:28-30`), account block at the bottom. Topbar
height goes from the current 56 px (`h-14`) to 44 px (`DESIGN.md:168`).

S15. Settings: Ajustes › Apariencia offers theme (Claro/Oscuro/Sistema) and the
7 palettes, saved instantly with an inline "Guardado", persisted in
`localStorage` and applied without flicker (`DESIGN.md:177-188`). Settings pages
use 32–56 px padding (`DESIGN.md:152-155`). The existing `?tab=` URL contract of
`app/ui/views/config.vue` is preserved.

S17. The eslint `@primevue/*` restricted group must not block the module the
configuration itself requires. The guard is narrowed so `@primevue/nuxt-module`
stays importable from build configuration, while `primevue`, `primevue/*` and
the remaining `@primevue/*` entry points stay blocked outside
`app/shared/vendor/primevue/`.

S16. Contrast is measured, not assumed: every palette × theme combination meets
WCAG 2.2 AA — 4.5:1 for body text, 3:1 for non-text (`DESIGN.md:116-129`).

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S2, S3, S4, S5 | inline | 73ccc89 |
| T2a | S8, S9, S10, S12 | worker | |
| T2b | S6, S7, S17 | worker | |
| T2c | S11 | worker | |
| T3 | S13 | worker | |
| T4 | S14 | worker | |
| T5 | S15 | worker | |
| T6 | S16 | verify | |

T1 — Package delta: remove the dead dependencies of S2, clean the matching
`eslint.config.ts` restriction groups, add the S3 packages, keep S4. No source
file changes beyond eslint config. Check: `bun install` resolves, `bun run lint`
and `bun run typecheck` stay green in `@crm/web`, and the vitest suite still
passes.

T2a — Theme foundation: rewritten `tokens.css` (S8), the 7 palettes (S9), Inter
replacing Roboto (S10), Tailwind `@custom-variant dark`, anti-FOUC script and
palette persistence (S12). Removes `@fontsource/roboto` once nothing imports it.

T2b — PrimeVue wiring: `@primevue/nuxt-module` with `autoImport: false`, the
`definePreset` preset over `aura-compat` reading the S8 CSS variables, the
`app/shared/vendor/primevue/` barrel, `tailwindcss-primeui`, and the eslint
guard correction of S17. Depends on T2a tokens.

T2c — Icons: Keyline vendored from `@iconify-json/keyline-icons` and registered
with `addCollection`, keeping the 39 current export names, then removing
`@phosphor-icons/vue` (S11).

T3 — Login aesthetics on the v2 system.

T4 — Left sidebar: width, collapse, resize, groups, active state, 44 px topbar.

T5 — Ajustes › Apariencia: theme + 7 palettes, instant save, no flicker.

T6 — Contrast audit across 7 palettes × 2 themes, reported per combination.

## Log

L1 (user, verbatim): "Analiza el @docs/PRD-v5.md y el @DESIGN.md e implementa
con ODD los cambios. Me gustaria que primero se agregen/eliminen los paquetes
que se usan o no se usan mas, luego las configuraciones iniciales, luego la
mejora estetica del login, luego del laterla izquiero, luego la configuracion"

L2 (user, verbatim): "Perdon, movete a la rama Develop y ahi implementa"

L3 (agent correction): an earlier reading of `apps/web` described an Octane
(`.tsrx`) app. That was the `main` tree. On `develop`, `apps/web` is Nuxt 4 +
Vue 3.5; `.github/workflows/ci.yml:32` records that the legacy Octane and Vue
SPA apps were removed. PRD-v5 §10 is therefore compatible with the real stack.

L4 (evidence, R7 of `docs/PRD-v5.md:585`): PrimeVue 5 licensing resolved. The
PrimeUI Community license is free for organizations with fewer than 5
developers, fewer than 10 employees, under USD 1M annual revenue, under USD 3M
outside funding, and that are not public-sector or educational
(`@primevue/nuxt-module@5.0.4/LICENSE.md`). It requires a registered key with
annual renewal, supplied through `runtimeConfig.public`. R7 is no longer
blocking; obtaining the key stays an owner action (S5).

L5 (scope): `docs/DESIGN.md` specifies only the Tareas/Tiempo screens; it has no
login section and no settings-screen section. T3 and T5 therefore derive from
the root `DESIGN.md` rules, which it declares authoritative on conflict
(`DESIGN.md:14`).

L6 (deferred): PRD-v5 §10.4 defines a blocking 2-day spike (bundle budget
< 180 kB gzip on `/tasks`, `InputOtp` with leading zeros, preset density vs
`DESIGN.md`). `/tasks` is not in this feature's scope, so the bundle measurement
is deferred to the Tareas feature; T2b covers the preset-density half.

L7 (T1 evidence): commit `73ccc89`. Independent verification returned `pass` on
S2, S3, S4 and S5, with `bun install --frozen-lockfile`, `lint`, `typecheck`,
`vitest` (193 tests) and a clean-copy `nuxt build` all at exit 0.

L8 (native review of T1, lineage `review-330615251be2d30e`, approved and
acknowledged): two non-blocking advisory findings, both reliability WARNINGs.
`R3-package-allowlist` — `@iconify-json/keyline-icons` fell outside the "and no
others" wording of S3; S3 is rewritten to name it, since the package is correct
and the spec text was not. `R3-primevue-module-restriction` — the
`@primevue/*` eslint group also matches `@primevue/nuxt-module`, the module the
configuration itself needs. Harmless today because guard 1 matches only
`app/**` while `nuxt.config.ts` sits at the package root, but it becomes real
when T2b imports the preset from `app/`; recorded as S17 and fixed there.

L9 (slice boundary): `develop` carries 171,502 authored changed lines across
193 commits since `origin/main`, far past the ~400-line review slice. Each task
of this feature is reviewed as its own commit range, never as the accumulated
branch. Delivery shape for `develop` as a whole is the owner's decision.

L10 (advisory, out of scope here): `vue-sonner` is vendored in
`app/shared/vendor/toast/` but has no eslint guard entry — a pre-existing gap,
not a regression of T1. `.pi/skills/zag/SKILL.md:18`, `.agents/skills/zag/SKILL.md:18`
and `PRODUCT.md:11` still describe the dependencies T1 removed.
