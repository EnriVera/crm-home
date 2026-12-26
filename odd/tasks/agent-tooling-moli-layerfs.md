# Agent tooling: Moli tapes that stay honest, LayerFS tasks that actually run

Two skills exist and are well written; neither delivers its promise yet. Moli's
runner can report green on a click a user could not perform, and LayerFS's loop
cannot execute a single command because its engine speaks the wrong framing.

## Specs

S1. "La idea de lo de moli es crear una skill (que ya esta creada) para
    automatizar prueba de la web usando moli y creardo un docuemnto para crear
    pruebas exitosas/ pruebas fuera de lo pedido para probar que nada se rompio
    del flujo."

S2. "Tambien buscar y probar que la prueba se rapida, que no tarde horas en
    realizar 1 pruebas, se pprodria gaurdar los click que se ahcen para no
    tardar en buscar como/donde se hacen lo click, etc"

S3. "La idea de layerfs es crear una nueva skill (que ya esta creada) para que
    las tareas se lancen con layerfs para que el desarrollo sea mas rapido y no
    se pisen los cambios, cuando vuelvan los cambios un agente se encarga de
    solucionar los conflictos que sucedan"

S4. "si no se puede usar kiri, cambiemos a docker"

S5. A tape that reports PASS must mean the flow works. Every path that can turn
    a real failure into a pass is a defect of the skill, not a detail: the
    native review found three of them in `moli-flow.ts` and they are listed in
    D1. S1's "probar que nada se rompio" is worth nothing while they stand.

S6. The speed claim must be measured on this repo and written with its numbers,
    not asserted. Current measured baseline, production build, warm session:
    login with OTP 1.2 s, orbit (9 routes, 26 assertions) 3.9 s.

## Decisions

D1. The three false-green paths the review found, fixed before anything else:
    (a) `moli-flow.ts:230-239` the click fallback catches every error, not only
    the missing-geometry timeout it documents, so a click blocked by an overlay
    or a disabled control is retried as a DOM click and recorded as passed;
    (b) `moli-flow.ts:58-62` the first argument not starting with `--` is taken
    as the tape path, so `--base <url>` before the tape silently selects the URL
    as the filename; (c) `moli-flow.ts:87-88` the OTP poll checks its deadline
    only between requests and fetches without an abort signal, so a stalled
    Mailpit blows past the budget. (R3-001, the probe closing the shared
    browser, and R2-004, `cleanup.ts` always printing ok, are the same class.)

D2. S2's "guardar los click" is already half-built: a tape IS a saved click map.
    What costs time is AUTHORING one — hunting for a selector in the DOM. So the
    answer is a generated selector catalog (every `data-testid` in `apps/web`
    with its file and what it does), not a recorder. A recorder captures a
    human's clicks; nobody is clicking here.

D3. LayerFS moves off Kiri to the real `dockerd` on `/var/run/docker.sock`
    (29.10.1, API 1.57), which sends the `multiplexed-stream` framing LayerFS
    1.x requires. Evidence for the move: Kiri 0.3.1 and 0.3.3 both answer
    `application/vnd.docker.raw-stream`, and the required literal is compiled
    into `/usr/bin/kiri`.

D4. Prefer a Store that needs no sudo. The current one is root-owned under
    Kiri's volume tree, the askpass helper now points at a deleted
    `~/.env.password`, and every `./lf` call re-execs `sudo -E`. If LayerFS 1.x
    accepts a user-owned Store path and a bind mount, that removes the password
    file from the loop entirely. Verified by T3 before anything is migrated.

D5. A skill is not done because its text is right. Each one closes with the
    command that proves it: a tape run that goes red when the app breaks, and a
    `./lf run` that executes a command in a sandbox.

## Tasks

| ID | Specs | What | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | S5, D1 | Fix the false-green paths in `moli-flow.ts` and `cleanup.ts`, each pinned by a test | worker | |
| T2 | S1, S2, D2 | Selector catalog generator + rewrite `references/test-authoring.md` around it, including out-of-scope orbit tests | worker | |
| T3 | S4, D3, D4 | Prove LayerFS 1.x runs a sandbox on real dockerd, with or without sudo | explore | done, see L5 |
| T4 | S3, S4, D3 | Migrate image/volume/Store, repoint `lf.env`, make `./lf run` work end to end | parent | |
| T7 | S3 | Refresh the Store's `node_modules`: it predates the live tree and `sync` cannot carry it | parent | |
| T8 | S5 | The login tape's `verify` click always falls back to `dom-click: stale geometry` | open | |
| T5 | S3, D5 | Rewrite `layerfs-tasks` around the working loop; prove the resolver path on a real conflict | worker | |
| T6 | S6 | Re-measure the tape numbers and correct both skills' claims | parent | |

## Log

L1. Original request, verbatim: "ok, mejoremos las skill de moli con lo que se
    encontro con las pruebas y tambien mejorar el flujo de trabajo con layerfs,
    si no se puede usar kiri, cambiemos a docker
    1- La idea de lo de moli es crear una skill (que ya esta creada) para
    automatizar prueba de la web usando moli y creardo un docuemnto para crear
    pruebas exitosas/ pruebas fuera de lo pedido para probar que nada se rompio
    del flujo. Tambien buscar y probar que la prueba se rapida, que no tarde
    horas en realizar 1 pruebas, se pprodria gaurdar los click que se ahcen para
    no tardar en buscar como/donde se hacen lo click, etc
    2- La idea de layerfs es crear una nueva skill (que ya esta creada) para que
    las tareas se lancen con layerfs para que el desarrollo sea mas rapido y no
    se pisen los cambios, cuando vuelvan los cambios un agente se encarga de
    solucionar los conflictos que sucedan"

L2. Where the Moli defects come from: the native review of the T19 candidate
    (lineage `review-c4016d4d2479d87d`) read `moli-flow.ts` because the file had
    drifted into the candidate. Its readability and reliability lenses reported
    them independently. One (`soft: true` steps not counting toward the exit
    code) was already fixed in `021de26`; the rest are open and listed in D1.

L3. Engine evidence gathered inline before planning: `docker version` reports
    Server 27.5.1 with `Root=/var/lib/kiri` (the CLI's context is Kiri), while
    `/var/run/docker.sock` answers `29.10.1`, API `1.57`, from an active
    `dockerd`. Both `layerfs-crm-runtime:latest` (`db09ff1ddc02`) and a
    `layerfs-cache/sandbox` image are registered in Kiri's daemon, and the
    `layerfs-crm-home` volume resolves to `/var/lib/kiri/volumes/...`, so the
    image and the volume still have to reach the real daemon.

L5. T3 answered by measurement, not by reading. Plain dockerd on
    `/var/run/docker.sock` answers the exec upgrade with
    `HTTP/1.1 101 UPGRADED` + `Content-Type: application/vnd.docker.multiplexed-stream`,
    exactly what `http.rs:512-523` demands and what Kiri fails to label.
    Engine 29.10.1, ApiVersion 1.57, MinAPIVersion 1.40, so LayerFS's hard-pinned
    `/v1.54` is inside the range. `layerfs-crm-runtime:latest` is
    `sha256:1254f3967197…` there; volume `layerfs-crm-home` is Driver local,
    Scope local, `Options: null`, which is what `plain_volume` requires
    (`container.rs:41-91`). Data root is btrfs, accepted by `kernel_guard`.

L6. D4 is ANSWERED NO for LayerFS 1.x: the Store cannot leave root. Two
    independent refusals, both in the engine: `sandbox/create.rs:313-320` accepts
    no `setup.store` other than `/layerfs-store/global/store.sqlite`, and a
    bind-backed volume is rejected because `plain_volume` demands empty `Options`
    while a bind always reports them. So the host path is forced under the Docker
    data root (`root:root 0710`) and every `lf` call keeps its `sudo -E`.

L7. Store migrated Kiri → Docker with `sqlite3 .backup` (`integrity_check: ok`,
    281 MB). The Docker copy was from 22:37, before the `lf sync` that brought
    `main` up to date at 22:59, so the newer side was the Kiri one.

L8. `./lf run` executes, and it is fast: `node -v && bun -v && pwd` returned
    `exitCode 0` in **0.726 s** wall, and the tree inside is the real one
    (`node_modules` present, the 14 current views, the feature document).

L9. But the sandbox cannot yet VERIFY anything, which is the point of having it.
    The web suite fails 43/43 with `no tests`: `[TSCONFIG_ERROR] Failed to load
    tsconfig '.nuxt/tsconfig.json'`, and `nuxt prepare` cannot fix it from inside
    because `nuxi requires @nuxt/kit to be installed in your project`. Root cause:
    the Store's `node_modules` is the one `lf init` captured in the web-v3 era,
    and `sync` enumerates `git ls-files`, so dependencies can never reach the
    Store that way. Hence T7. This is the honest state: the engine question is
    settled, the workflow question is not.

L10. T6 measured on the production build at `b7e2908`, four runs each: login
     with OTP 1.3 s over 12 steps, orbit 3.9 s over 9 routes and 26 steps, of
     which 17 are assertions. The old "26 assertions" was wrong. The guide now
     also carries the tape going RED, which matters more than the green numbers:
     a renamed testid stops it at the named step with exit 1 and a screenshot,
     and stopping the API breaks it at step 3 the same way. Both observed.

L11. T8, diagnosticado el 2026-12-20 (el worker se colgó 30 min intentando un servidor
     vivo; la rama quedó vacía y el diagnóstico se hizo estático): **la hipótesis del
     `:disabled` queda descartada y la de geometría vieja confirmada.** El clasificador
     (`isStaleGeometryClickError`) solo acepta un timeout cuyo mensaje diga "element is
     not visible", y descarta explícitamente "element is not enabled"; además el fallback
     comprueba que el control sea accionable antes de caer al click de DOM. Un botón
     deshabilitado habría fallado el step, no caído al fallback. La pantalla de OTP es
     justo el caso documentado: Moli pinta la geometría a demanda y tras un cambio de
     ruta el botón está montado sin caja, así que el hit-test se rinde a los 400 ms. El
     fallback hace su trabajo; los ~450 ms son el costo de sondear.
     **Lo que sí era un agujero:** el step con `dom: true` no comprobaba nada —un control
     deshabilitado se "clickeaba" y el step pasaba—, el mismo falso verde que T1 vino a
     cerrar. Cerrado: ambos caminos de DOM exigen un control accionable.
 every login run reports
     `click verify 439-454 ms (dom-click: stale geometry)`. The button at
     `login-verification.vue:150-157` carries `:disabled="!canVerify"`, so the
     likely cause is that the tape clicks in the same tick the OTP finishes
     typing, before Vue re-enables it. The fallback hides the race instead of
     surfacing it, which is exactly the class of thing T1 set out to stop:
     the step is honest about falling back, but 450 ms of every run is spent
     there. Diagnose before trusting that step.

L4. `sudo` is currently broken: `~/.lf-askpass` sources `~/.env.password`, which
    no longer exists (`No such file or directory`). Nothing root-owned can be
    read or migrated until that is resolved or D4 removes the need.
