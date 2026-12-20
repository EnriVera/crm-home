---
name: moli-e2e
description: Drive and replay browser tests of the running web app with Moli, in seconds instead of hours. Use when the task asks to test the web app, click through a flow (login, OTP, CRUD, navigation), prove a change broke nothing else in the app, or fix a browser test that turned slow and flaky. Tapes live in apps/web/tests/moli/.
---

# Test the web with Moli, in seconds

A tape is a recorded click map: a small JSON file with the selectors, actions
and assertions of one flow. Exploring the UI happens once, when the tape is
written. From then on the tape is replayed, so nothing searches the DOM again
and no model sits in the loop. That is the whole speed story.

## Run a tape

```bash
# once per machine, keep it alive: it owns the browser and its cookies
moli serve --port 9222 --layout --timeout 60

# every run: sub-second page loads, per-step timings, hard time budget
bun .pi/skills/moli-e2e/scripts/moli-flow.ts apps/web/tests/moli/login.json
bun .pi/skills/moli-e2e/scripts/moli-flow.ts apps/web/tests/moli/orbit.json
```

Exit codes: `0` pass, `1` a step failed or the budget was exceeded, `2` usage or
CDP connection error. A failure names the step and leaves a screenshot in
`.moli-flow/`.

Flags: `--base <url>`, `--budget <ms>` (0 disables), `--shot on-fail|always|never`,
`--json`, `--cdp <url>`. To learn how a selector resolves before writing it
into a tape:

```bash
bun .pi/skills/moli-e2e/scripts/moli-flow.ts --probe "[data-testid=tasks-new]" --url /tasks
```

Before probing, read the generated catalog
[references/selectors.md](references/selectors.md): every `data-testid` in
`apps/web/app/**` grouped by screen, with its component and `file:line`. After
adding or renaming a `data-testid`, regenerate it with
`bun .pi/skills/moli-e2e/scripts/selector-catalog.ts`.

## The four rules that keep a run short

1. **Test the built app, not the dev server.** `bun --filter @crm/web build`
   (7 s) then `PORT=5175 node apps/web/.output/server/index.mjs`. Vite dev
   re-optimizes dependencies and reloads mid-mount, so a tape against `nuxt dev`
   randomly waits ten seconds for a module that never arrives.
2. **Keep the session, do not repeat the login.** Moli keeps cookies in the
   browser context while the server lives, so `login.json` runs once and every
   later tape starts signed in. Only the login tape carries
   `"freshSession": true`. For a session that survives a `moli serve` restart,
   run it with `--profile-dir`.
3. **Selectors first, layout last.** `[data-testid=...]` costs nothing;
   `--layout` costs a paint. Ask for `"visible": true` only when the assertion
   is about a painted box (contrast, touch targets, screenshots). Otherwise the
   default `attached` state answers in milliseconds.
4. **Assert, never sleep.** `waitFor`, `expect`, `expectGone` and
   `waitForUrl` wait for the condition and return as soon as it holds.
   `expectUrl` **does not wait**: it checks the current URL once and throws if
   it does not match; use it after the URL has settled, or use `waitForUrl` to
   wait for a navigation. A `sleep` step prints a warning because it is the
   usual way a 1 s flow becomes a 30 s one.

Measured in this repo on `b7e2908`, with the production build served on
`PORT=5175` and `moli serve --port 9222 --layout --timeout 60`, warm session
(the second consecutive run, 2026-12-20):

- **Login with OTP and Mailpit: 1.3 s** of steps, 12 steps, 1.6 s wall clock.
- **Orbit tape: 3.9 s** of steps, 4.1 s wall clock. It covers 9 routes in 26
  steps, of which 17 are assertions: the screen's own testid is there and its
  `*-error` is not.

Four runs of each stayed within 1.19–1.34 s for login and 3.37–3.88 s for
orbit, so read these as ±10%. Far above that means a `sleep`, a dev server, or
a missing `--timeout 60`. A red run is not cheap either: a missed `expect`
waits its whole `timeoutMs` (10 s default) before it fails.

## Facts about Moli that cost time to learn

- `moli serve --timeout` defaults to **10 s per request**. A cold Nuxt dev
  module takes longer, Moli fails the fetch, the SPA never hydrates and the
  failure looks like a broken app. Raise it with `--timeout 60`.
- A client-side route change keeps the **old layout geometry**: an element is
  mounted but has no box, so a hit-tested click waits and gives up. Only that
  missing-geometry case falls back to a DOM click, reported as
  `(dom-click: stale geometry)`; an overlay intercepting the click, a disabled
  control or any other error fails the step. A step with `"dom": true` is an
  explicit DOM click and reports `(dom-click)`; it still requires the control to
  be actionable, so a disabled one fails instead of passing silently. A paint (`shot` step, or a
  screenshot) refreshes the geometry when a step really needs a box.
- `browser.close()` over CDP tears down Moli's browser and with it the session.
  The runner closes only its own tab and exits.
- Every run opens a fresh tab: leftover tabs from earlier runs keep an older app
  instance and an older route.
- OTP codes are read from Mailpit (`MAILPIT_URL`, default
  `http://localhost:8025`) by the `otp` step: the code is requested by the app,
  never invented.

## Tape format

Tape fields: `name`, `baseUrl` (default `http://localhost:5175`), `budgetMs`
(default 15000), `clickTimeoutMs` (default 400), `freshSession`, `vars`,
`steps`.

| Verb | Fields | What it does |
| --- | --- | --- |
| `goto` | `url` | Navigate relative to `baseUrl` |
| `click` | `selector`, `nth?`, `dom?`, `timeoutMs?` | Hit-tested click; DOM-click fallback only for stale geometry |
| `fill` | `selector`, `value` | Set an input value |
| `keys` | `selector`, `text`, `delayMs?` | Focus and type, for cell inputs like the OTP |
| `press` | `key`, `selector?` | Press a key on an element or the page |
| `waitFor` | `selector`, `visible?`, `timeoutMs?` | Wait until attached (or painted with `visible: true`) |
| `waitForGone` | `selector`, `timeoutMs?` | Wait until hidden or detached |
| `waitForUrl` | `pattern`, `timeoutMs?` | Wait until the URL matches a regex |
| `expect` | `selector`, `text?`, `visible?`, `timeoutMs?` | Wait, then assert optional text |
| `expectGone` | `selector`, `timeoutMs?` | Assert the element is absent |
| `expectUrl` | `pattern` | Assert the current URL once (does not wait) |
| `otp` | `email`, `var`, `timeoutMs?` | Read the 6-digit code from Mailpit into a variable |
| `shot` | `path?` | Screenshot (and refresh layout geometry) |
| `sleep` | `ms` | Fixed wait; warned, avoid it |

Any step accepts `id` (the label in the report), `soft: true` (a failure is
recorded but does not stop the tape), and `skipIf: { selector, visible? }`
(skip when the condition holds). Variables use `{{name}}`; the value `$unique`
in `vars` expands to a fresh `moli-<timestamp>@example.com` address, so a run
never collides with an earlier one.

## Housekeeping

- Tapes create real users in the dev database. Clean what a run leaves:
  `bun apps/web/tests/e2e/cleanup.ts --prefix moli`.
- The existing Playwright smoke suite stays as it is (`apps/web/tests/e2e`,
  one browser, CI job). Tapes are for fast click-throughs and for the orbit
  around a change; unit behaviour belongs in `apps/web/tests/unit`.
- Read [references/test-authoring.md](references/test-authoring.md) before
  writing a new tape: what makes a test pass, which out-of-scope tests to add
  so a change cannot break the rest of the flow, and the checklist to run
  before calling a tape done.
