# Design audit 003: the 14 findings, and an app that does not feel empty

Closes the 14 findings of the design review of 2026-12-14, taken from real
screens running at 1440x900 and 390x844, in light and dark. Adds the loading
and feedback motion the owner asked for.
Branch: `develop`.

## Specs

The visual contract of PRD-v4 §7-§9 and `DESIGN.md` is frozen: no spec here
changes a palette, a token, a typeface or the icon set. Every fix is
hierarchy, rhythm, density, empty state and motion.

### The 14 findings

S1. The four KPI cards of the dashboard say the same kind of thing the same
way. Today "Ingresos del mes" and "Gastos del mes" render no value at all
while "Tareas" and "Clientes" render `0`, which reads as broken rather than as
empty. Find out first whether the value is missing or the data is: if the
dashboard never asks for the amounts, that is a defect to fix, not a layout to
restyle.

S2. One screen, one protagonist, one main action (oil-ui). The dashboard
offers two solid primary buttons at once — "+ Nueva tarea" in the header and
"Creá tu primera tarea" in the hero — and they are the same action. One of
them stops being primary.

S3. A user with no data sees one invitation, not six. Today the dashboard
stacks a hero card, three separate "Todavía no hay…" boxes and a row of
zeros. What survives is the one thing that tells the user what to do next;
the rest either disappears while empty or stops shouting.

S4. The same is true of `/incomes`, `/expenses` and `/transfers`: the header
button, the dashed "Agregar …" card and the "Cargá el primero" line are three
invitations to one action. One stays.

S5. Sibling cards say "nothing" the same way. "Último ingreso" draws an em
dash where its siblings draw `$ 0`.

S6. The empty board of `/tasks` reads as empty, not as broken: today roughly
130 px of dead space sit between the column headers and the drop zones.

S7. On the desktop width the three columns of the board use the space they
have; today they stop at about two thirds and the right third is dead.

S8. On a phone every section of the navigation is reachable. Today the bar is
cut at the right edge in the middle of "Clientes", with nothing saying that it
continues, so sections are invisible and undiscoverable.

S9. The identity block shows one line of identity, not the same string twice
truncated. A user whose name is unknown is not a user whose name is their
email printed twice.

S10. The brand appears once above the fold on a phone. Today the header and
the breadcrumb both say "CRM-HOME" within 390 px.

S11. The breadcrumb does not end in the same word as the title directly below
it ("… / Tareas" over "Tareas").

S12. The columns of the board on a phone show that they continue: today they
are cut mid-word ("En prog…") with no scroll affordance.

S13. One button, one construction. The dashboard writes its "+" as text while
the rest of the app uses the icon.

S14. The "Invalid PrimeUI License" banner does not cover the interface in
development. `NUXT_PUBLIC_PRIMEUI_LICENSE` removes it; if no license is
available, the banner is kept out of the way instead of over the content.

### The app does not feel empty (owner request, L1)

S15. Every screen that loads data shows the SHAPE of what is coming while it
loads, not a blank area and not a spinner in the middle of the page: the list,
the board and the cards render their own skeleton, with the same geometry the
real content will have, so nothing jumps when the data arrives. A skeleton
that changes the layout when it is replaced is worse than none.

S16. An action the user takes answers immediately. A control that starts work
shows it is working on itself — the button that saves, the one that creates,
the one that starts the timer — instead of leaving the user wondering whether
the click landed.

S17. Content that arrives does not pop. Lists, cards and board columns enter
with the three basic motions oil-ui asks for, and the motion follows
`DESIGN.md` §7: it serves the reading, it is not decoration.

S18. The motion respects `prefers-reduced-motion`: where the system asks for
less motion, the interface still communicates state, without the movement.

S19. Nothing invented in the empty state. A skeleton does not show fake rows
of plausible data that could be mistaken for real content, and no screen
claims a number it does not have.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S2, S3, S13 | worker — the dashboard | `f8a12a7` |
| T2 | S4, S5 | worker — the three finance screens | `6e37070` |
| T3 | S6, S7, S12 | worker — the board | `81ed558` |
| T4 | S8, S9, S10, S11 | worker — the shell on a phone | `2fd7784` |
| T5 | S15, S19 | worker, after T1-T4 — the skeletons | — |
| T6 | S16, S17, S18 | worker, after T5 — the feedback and the motion | — |
| T7 | S14 | inline — the license banner | — |
| T8 | all | real screens again, then an independent visual review | — |

## Log

L1. Owner request, verbatim: "Instala lo nuevo de oil-ui y arregla todos los
allasgos. Me gustaria que la app no se cienta bacia que tenga micro
interacciones de carga, etc".

L2. The audit was taken from real screens, not from the source: 1440x900 and
390x844, light and dark, captured in `/tmp/crm-design-baseline/`. The findings
and the evidence are the table shown to the owner on 2026-12-14.

L3. antislop mode for this session: `after` (session override), chosen by the
owner for the previous audit. Hence: audit first, the owner picks, then fix.
The owner picked all 14.

L4. oil-ui was updated from 0.26.0 to 0.35.4 before this work started.

L5. The frozen visual contract was checked before proposing anything: PRD-v4
§7-§9 plus the tokens of §11.3, and `DESIGN.md` §8 lists absolute bans. No fix
here touches identity. If a fix seems to need a new token, it stops and asks
instead of inventing one.

L6. S14 (the PrimeUI license banner) is NOT fixed and must not be. The banner
is injected by the PrimeVue module itself, inside a closed shadow root
attached to the body, as license enforcement. Hiding it with CSS or removing
the node would be defeating a license check, not fixing a layout problem.
The only correct resolution is a license key in `NUXT_PUBLIC_PRIMEUI_LICENSE`,
which is the owner's to supply; the configuration already declares the
variable (`nuxt.config.ts:97`). Until then the banner covers the bottom right
corner in development only. S14 stays open on the owner, not on the code.

L7. Correction to the record. The worker that closed T4 reported using the
antislop mode `during`, on the grounds that its brief instructed it to
implement and to hold the listed skills as the standard. No brief of this
session said that, and the session mode chosen by the owner is `after`. The
mode stays `after`; a worker may not infer a mode from the fact that it is
implementing. Nothing it built depended on the difference, but the notice
that tells the user which mode is active has to be true.

L8. T1-T4 are committed. Nothing in this feature has been seen in a browser:
the four workers were forbidden to start the dev server or run Playwright so
they would not collide, so every layout decision is reasoned from the CSS and
the unit contracts. T8 (real screens again) is the check that is still owed.

L9. What the four workers found and did NOT fix, kept for the next session:
- **the catalog** (`apps/web/i18n/i18n.config.ts`): the finance empty states
  still invite in prose ("Cargá el primero"), `dashboard.newTask` still
  carries the "+" the icon now draws, and `dashboard.recentEmpty`,
  `dashboard.activityEmpty` and `dashboard.chart.empty` are now unused. The
  proposed replacement copy states what appears there instead of repeating
  the call to action.
- **`use-dashboard.ts` hides the currencies it loads**: exposing them would
  remove the two extra API calls the money fix pays.
- **"Próximas tareas" lists the five most recently UPDATED tasks**, so the
  title is wrong; `dashboard.recentTitle` ("Últimas tareas") already exists.
- **The app contradicts DESIGN.md §4 and §8 in three places**: every card
  carries `border border-border` where §4 asks for surface plus shadow; the
  buttons are pills where §4 asks for 8 px; and the activity rows and the
  category chip use a green icon tile, green outside the five uses of §1.
  This is a decision for the whole app, not for one screen.
- **`/clients` and `/config` still carry the triple invitation** (header
  button, dashed tile, "Agregá el primero"). `/tasks` and the finance
  screens are now consistent.
- **With no account and no movement the currency symbol resolves to ""** and
  the amount renders as a bare " 0". It needs a product decision on which
  currency to assume.
- **The dashboard's empty state is the only one in the app wrapped in a
  card**; the others are a dashed line of text.
- **`project` and `timer_run` are still deleted privately** by their own
  suites instead of by the shared test cleanup.
