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
`app/shared/vendor/icons/` and registered with `addCollection` of
`@iconify/vue/offline`, with no runtime calls to the Iconify API
(`DESIGN.md:219-225`). The 38 icons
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
| T2a | S8, S9, S10, S12 | worker | fe4b0ce |
| T2b | S6, S7, S17 | worker | 265ca29 |
| T2c | S11 | worker | 5c22eaa |
| T3 | S13 | worker | aa45e75 |
| T4 | S14 | worker | d7517a6, 7ccb1b4 |
| T5 | S15 | worker | d32ae9a, b8066ce, 0f44867 |
| T6 | S16 | verify | audit: FAIL |
| T7 | S16 | worker | 864b4e0 |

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

T7 — Fix the six failure classes T6 measured and land its regression probe, so
S16 holds instead of being asserted.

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

L25 (T7 evidence, S16 now holds): commit `864b4e0`. RED observed (60 cells
under threshold); GREEN in both engines, no blocking pair left.
`lint`/`typecheck` at exit 0, vitest 249/249, `tests/e2e/contrast.spec.ts`
exit 0. Class 3 and 4 were resolved by separating the label into
`--error-foreground` (white light, near-black dark) instead of moving
`--error`; Solarized's dark class-1 failure lived in the derivation, so the dark
`--primary-hover` went 22 % → 26 % white rather than moving its green. Every
other move is OKLCH lightness only.

L26 (L24 corrected): the two engines are not both Chromium. `gentle-browser`
drives the Gentle Shell webview, which on Linux is **WebKitGTK 4.1**, so the
cross-check was Chromium 156 vs WebKit — a stronger comparison than L24 claimed.
The anchor defect showed as 16 differences (Tokyo light zone `#e3dcde` in
Chromium vs `#dcdde3` in WebKit, and the same in Nord, Catppuccin and One dark);
with relative colour syntax the hue differences are 0 and the 8 remaining are
±1 in one channel. Also: `gentle-browser eval` takes expressions only, so a
probe has to be injected as a `<script>`.

L27 (L23 corrected by measurement): class 2 also failed in the dark theme
(`warning` on its chip over `surface`, 4.41 in Nord dark), fixed by the same
move. Class 4's binding pair in Nord dark was not `error on surface` (4.42) but
`error on error-fill chip over surface` (3.65) and `error on fill` (3.79), which
is why `--error` had to rise to L 0.87. Class 1's dark case is Solarized alone,
and its cause is the derivation, not the palette green.

L28 (T7 carry-overs, parent's call): `DESIGN.md` §2.1/§2.3 no longer match
`tokens.css` — 12 tokens moved, `--error-foreground` is new, and the derivation
is relative colour syntax, not `color-mix` percentages. The brand ramp
`--color-primary-700` (#15803d) did not move and the PrimeVue preset maps it,
so PrimeVue's green and the semantic primary differ slightly. The dark `--error`
is now a pale #ffaea5 with a near-black label: the only lever left once classes
3 and 4 pull apart. The warning chip border went from `warning/40` to solid
(`warning/70` also passed at 3.08 and is softer). The `--rule` / `--error-fill`
3:1 advisory is untouched and still open.

L23 (T6 result, S16 = FAIL): measured in Chromium on the live stylesheet
(`localhost:5175/login`, tokens resolved through `getComputedStyle` on a probe
and converted via a 1×1 canvas), cross-checked against a blank page carrying
only `tokens.css` in Playwright Chromium 156 and recomputed in Python: identical
failure sets, 0 mismatches. 8 of 14 combinations are clean; 6 fail at least one
4.5:1 pair. Six failure classes:

1. `primary-text` on `selected` — the active nav item — 3.90–4.42 in catppuccin,
   one, tokyo, neutro and nord light, and solarized dark.
2. `warning` light everywhere: 3.69–4.35 on `zone`, 4.02–4.38 on `background`,
   3.29–3.84 on its own chip over `zone`, in all 7 light palettes.
3. White on the solid `error` button (`client-drawer.vue:220`): **2.27** in all 7
   dark palettes. Confirms the carried 2.28, but the culprit is `--error`, not
   `--error-fill`.
4. `error` on `surface`/`fill`/its chip in nord, gruvbox, catppuccin and one
   dark: 3.65–4.42. Moving `--error` to fix this worsens (3), so both want one
   new solid-error token rather than a move.
5. `text-secondary` on `selected` in gruvbox, catppuccin and one dark:
   4.05–4.42. No UI instance today — latent.
6. The warning chip's `border-warning/40`: 1.64–2.50 against 3:1, and it is the
   chip's only boundary.

Advisory: `--rule` (1.18–1.38) and `--error-fill` (1.13–1.28) miss 3:1 in every
combination. `DESIGN.md` §2.4 names only icons, focus ring and priority bars for
that threshold, so hairlines are arguably outside it — but WCAG 1.4.11 bites for
an input whose only boundary is `--rule`.

L24 (cross-browser defect in the 611c827 fix): the `none` hue anchor is not
portable. `color-mix(in oklch, #e6e7ed, oklch(0 0 none) 3%)` resolves with the
hue carried in gentle-browser's Chromium, but Playwright's Chromium 156 resolves
it to a `none` hue and **paints the zone reddish** — verified by pixel,
`[227,220,222]` instead of `[221,222,228]` on tokyo light. The hue-0 anchor was
wrong and `none` is unreliable, so the derivation itself has to stop depending
on an anchor: CSS relative colour syntax
(`oklch(from var(--background) calc(l - 0.03) c h)`) states the intent directly
— same hue, same chroma, a step of lightness — with nothing to interpolate.
T7 owns it.

L21 (T4 evidence): commits `d7517a6` and `7ccb1b4`. RED observed (4 failures:
no `aria-current`, `[` inert, no resize `separator`). `lint`, `typecheck` at
exit 0; `apps/web` vitest 248/248, no existing test touched. Measured in
Chromium at 1440×900: topbar 44 px in every state, active item on `selected`
(`oklch(0.935 0 0)` light, `oklch(0.27 0 0)` dark) with `primary-text`, no green
background in the nav, drag to 289 px persisted and restored after a reload
while collapsed. L13's two carry-overs are closed: the dead `weight="fill"` prop
is gone and every collapsed item carries an accessible name.

L22 (T4 deviations and carry-overs): `docs/DESIGN.md` §7 asks for a workspace
selector (brand, name, "Espacio personal", chevrons); it needs product data that
does not exist yet and stays out of T4 — the brand tile and app name remain. The
`[` shortcut is a toggle, a superset of S14's "collapses". The collapse is
desktop-only: below `md` the sidebar is the horizontal strip the app already had,
and collapsing it there produced a row of unlabeled icons. The collapse toggle
reuses `PhList`, since Keyline has no panel glyph. The account block moved from
the topbar to the bottom of the sidebar and is now visible on mobile too. The
icon barrel still accepts the inert `weight` prop (L13 cosmetic leftover).

L19 (T5 evidence): commits `d32ae9a` (theme + 7 palettes as real previews,
inline "Guardado", `localStorage`, store as the single frontier, live
`prefers-color-scheme`), `b8066ce` (the duplicate listener in `auth.vue` removed
— it also called `window.matchMedia` at the top level of `setup`, where SSR has
no `window`) and `0f44867` (Apariencia as its own `?tab=apariencia`, second in
the bar; the enum only grew, so the six original ids and their deep links are
untouched). RED observed for both slices. `lint`, `typecheck` at exit 0;
`apps/web` vitest 240/240. Checked in the browser: one colour step per switch
with no intermediate frame, the stored palette already on `<html>` at
`DOMContentLoaded`, the canonical ring on a focused swatch, and every `?tab=`
deep link landing on its own panel.

L20 (T5 carry-overs): `app/domain/theme/palette-colors.ts` duplicates the core
colours of `tokens.css`, because a palette only resolves from the cascade when
it is the one applied to `<html>`; a test reads the stylesheet and fails on
drift. "Guardado" reports the local save: the palette has no account endpoint
and lives only in `localStorage`. The profile and session cards next to
Apariencia still carry the legacy 1 px border, so the tab mixes both languages
until a later slice restyles them.

L16 (T3 evidence): commit `aa45e75`. `lint`, `typecheck` at exit 0;
`apps/web` vitest green with `login.test.ts` and `otp-input.test.ts`
byte-identical. Screens checked in the browser in both schemes, with computed
styles probed (input 32 px, border-width 0, radius 8 px, ring `2px solid` at
offset 2). No RED was possible: T3 changes presentation only and `tests/` was
outside its surface. Four DESIGN.md conflicts resolved against PRD-v4, all in
the commit message: the green radial tint of PRD-v4 §8.2 removed (§8 bans
decorative gradients), the brand tile / check circles / shield badge made neutral
(§1 reserves solid green for the single primary action), the headline 32 → 24 px
(§3 reserves 32 px for the timer), and the `opacity-60` disabled button (white on
60 % green ≈ 2.4:1) replaced by the neutral fill.

L17 (T2a defect found by T3, fixed): commit `611c827`. The mix anchors were
`oklch(0 0 0)` / `oklch(1 0 0)`. In `color-mix(in oklch, …)` only a hue written
`none` is powerless — a hue of `0` with chroma `0` is a real 0° and gets
interpolated — so every derived token was rotated toward yellow in proportion to
its mix percentage. Measured in Chromium: dark `--primary-hover`/`--focus` at
hue 116.67 instead of the 149.57 of `DESIGN.md` §2.1 (the yellow-green focus ring
and links on the login screen), light at ~127. Anchors now carry `none`; the same
probe reads 149.579 dark, 150.069 light, Nord 131.06. Pinned by
`tests/unit/palettes.test.ts` ("anclas de color-mix"), which asserts the anchor
syntax because jsdom does not compute `color-mix`. This invalidates the premise
of the earlier contrast baseline: **T6 must measure the resolved values, not the
documented ones**.

L18 (T3 carry-overs): the six OTP cells are repainted from
`login-verification.vue` with `:deep()` because their 1 px border and 48 px box
live in `app/shared/vendor/otp-input/OtpInput.vue`, outside T3's surface; moving
them into the wrapper is a follow-up. The auth layout now delegates to the theme
store, and T5 added a store-level `prefers-color-scheme` listener: both are
idempotent, but one of the two should go. The "Invalid PrimeUI License" toast in
the screenshots is S5's owner action, not a defect.

L14 (T2b evidence and deviations): module, preset, barrel, `tailwindcss-primeui`
and the S17 narrowing landed. `bun install --frozen-lockfile`, `bun run lint`,
`bun run typecheck` and `nuxt build` at exit 0; `apps/web` vitest 220/220 (212
pre-existing untouched + 8 new). Root `bun run test` stays red only on the
`@crm/api` integration tests, which need `TEST_DATABASE_URL`.

Two deviations, not silent: (a) PRD-v5 §10 asks for a generated
`app/theme/preset.ts` that must never be hand-edited, which contradicts S7's
"switch without regenerating it"; S7 wins per the ODD contract, so the preset is
hand-written at `app/shared/vendor/primevue/preset.ts`, inside the eslint-exempt
vendor folder so it may import `@primeuix/themes`. (b) S7's `cssLayer.order`
omits Tailwind v4's `components` layer and Tailwind v4 emits no full layer-order
statement, so the order alone is inert in the browser; the theme option keeps
S7's exact value and `main.css` adds `@layer theme, base, components, primevue,
utilities;`. The theme reaches the module through `importTheme`, not
`options.theme`, because the module copies `options` into `runtimeConfig.public`
and an inline preset would be serialised into the client payload. L8's premise no
longer bites — the preset lives in the exempt folder — but S17 is implemented
anyway.

L15 (T2b carry-overs): PrimeVue's built-in locale is still English ("Choose
Date", "Page {page}"); it belongs to the task that brings the first components
in. The aura `surface` scale is mapped onto the DESIGN.md tokens (0→surface,
50→zone, 100→fill, 200/300/600→rule, 400/500→text-secondary, 700/800→sidebar,
900/950→background) — a judgement call documented in the preset, and T6's audit
does not cover PrimeVue's own components.

L12 (S11 corrections, from T2c): the barrel exported 38 `Ph*` names, not 39 —
S11 miscounted and is corrected above; all 38 were kept. The registration uses
`@iconify/vue/offline`, the same `addCollection` API without the API loader, so a
runtime Iconify call is structurally impossible; S11 is corrected to name it.
`DESIGN.md:220-221` ("trazo 1.75") does not describe the asset: all 19,432 Keyline
icons carry `stroke-width="2"` on a 24×24 grid, so at 12–18 px the rendered stroke
is ~1.0–1.5 px. The 1.75 rule applies to the custom state/priority icons of
`DESIGN.md:224-225`, outside T2c.

L13 (T2c carry-overs): `weight` is now inert (Keyline has one stroke variant), so
the active nav item in `app/layouts/default.vue:117` loses its filled drawing — a
visual decision for T4. Iconify adds `aria-hidden="true"` and `role="img"` by
default, which Phosphor did not; T4 and T3 check that no icon carrying meaning is
now hidden from assistive tech. Cosmetic leftovers for a later slice:
`apps/web/eslint.config.ts` still lists `@phosphor-icons/vue` in
`thirdPartyUiPackages`, `apps/web/components.json:18` still says
`"iconLibrary": "phosphor"`, and `app/ui/molecules/account-icon.vue:10` still
mentions phosphor in a comment.

L11 (T2a evidence): commit `fe4b0ce`. Tokens, 7 palettes, Inter, `@custom-variant
dark`, theme+palette store and anti-FOUC script landed. Measured baseline recorded
in memory `crm-web/design-tokens-derived-palettes`: all 7 palettes × 2 themes pass
AA for text on background/sidebar/zone/surface; Nord light primary was corrected
(#4f7a3a → #446e2e). Two gaps carried to T6: `warning` light (4.36:1 on zone) and
white text on the dark `error` fill (2.28:1, delete button in `client-drawer.vue`).

L10 (advisory, out of scope here): `vue-sonner` is vendored in
`app/shared/vendor/toast/` but has no eslint guard entry — a pre-existing gap,
not a regression of T1. `.pi/skills/zag/SKILL.md:18`, `.agents/skills/zag/SKILL.md:18`
and `PRODUCT.md:11` still describe the dependencies T1 removed.
