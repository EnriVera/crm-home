---
title: 0002 — Frontend como SPA de Nuxt 4 con ssr false
owner: TBD
sources:
  - apps/web/nuxt.config.ts
  - apps/web/package.json
  - apps/web/app/router/routes.ts
  - docs/PRD-v4.md
  - docs/PRD-v5.md
  - openspec/config.yaml
verified: 340e51f
status: current
---

# 0002. Frontend como SPA de Nuxt 4 con `ssr: false`

- **Status:** accepted
- **Date:** 2026-10-27 (commit `7c5efc4`, "docs(prd): add PRD v4 for Nuxt web-v3 with judgment day artifacts"), que fija la decisión **D-v4-1**; implementada en `apps/web` el 2026-12-08 (commit `a3fd249`, "refactor!: consolidate the three frontends into apps/web").
- **Deciders:** owner del proyecto, mediante la decisión **D-v4-1** de `docs/PRD-v4.md` §11.2. No hay registro de quién aprueba: TBD (owner: …).
- **Affects:** el contenedor `apps/web` completo — todas las features de frontend: auth, tasks, projects, clients, finance, time, schedules, config.

## Contexto

- El producto vive **detrás de un login** salvo tres páginas legales
  (`docs/PRD-v4.md` §11.2: "La app es 100% detrás de login salvo 3 páginas
  legales; no hay requisito SEO ni de first-paint server-rendered", con los
  no-goals de §5).
- El núcleo interactivo es client-only por naturaleza: timer en vivo,
  websocket, kanban con optimistic UI y `localStorage`
  (`docs/PRD-v4.md` §11.2). El SSR agregaría superficie de hydration bugs y
  una doble implementación del fetching (servidor + cliente) sin beneficio de
  producto.
- Nuxt se conserva igual porque aporta auto-imports acotados, módulos (Pinia,
  i18n, Tailwind), el dev server de Nitro, DevTools y una **ruta de migración**
  a SSR/hybrid vía `routeRules` si la Fase 3 lo pide (`docs/PRD-v4.md` §11.2;
  tabla de riesgos §17: "SSR/hybrid (D-v4-1) | SPA elegido; re-evaluar en Fase 3
  si hay requisito SEO/first-paint. `routeRules` es la ruta de migración").
- El stack de frontend se fijó en `docs/PRD-v4.md` §11.1 ("Stack frontend
  (web-v3, locked)"): framework **Nuxt 4**, Composition API con
  `<script setup lang="ts">` únicamente, TypeScript 5.9 estricto, Tailwind CSS
  v4, y una **tabla única de rutas en archivo** (`app/router/routes.ts`), nunca
  una carpeta `pages/`.
- El frontend fue reemplazado varias veces: `openspec/config.yaml` todavía
  describe `frontend: framework: octanejs (tsrx)` con las decisiones **D-SA1…D-SA9**
  (stack-alignment de 2026-09), pero ese stack ya no existe: `apps/web` es hoy
  Nuxt 4 (`apps/web/package.json` → `"nuxt": "^4.0.0"`), y las decisiones
  **D-v5-1…D-v5-9** de `docs/PRD-v5.md` (PrimeVue 5 con preset propio,
  imports por `shared/vendor/primevue/`, TanStack Query como única vía de
  lectura, SSE en lugar de websocket, reloj del timer en el servidor,
  identificador de tarea por proyecto, estados con categoría fija, tarifa por
  cascada con snapshot, captura de actividad local-first) se apoyan en el mismo
  frontend SPA.

## Decisión

El frontend es una **SPA de Nuxt 4 con el SSR desactivado**
(`ssr: false`).

En concreto:

1. `apps/web/nuxt.config.ts` declara `ssr: false` con el comentario que
   remite a la decisión: "PRD-v4 §11.2 (D-v4-1): the product lives behind a
   login, so the app is a SPA."
2. El módulo `pages` **queda encendido** (`pages: true`) aunque no exista
   carpeta `app/pages/`: es lo que consume `app/router.options.ts` y registra
   `RouterView` y el middleware del router; con `pages: false`, Nuxt 4.6
   cortocircuita `isPagesEnabled()` e ignora `router.options.ts`, dejando la
   app sin rutas (lo documenta el mismo archivo, §12.6).
3. La tabla de rutas vive en `app/router/routes.ts` y se expone como función
   desde `app/router.options.ts`; el módulo `pages` no genera ninguna ruta por
   archivos.
4. Como no hay render en servidor, el tema y la paleta se aplican **antes del
   primer paint** con un script anti-FOUC en `head` (`antiFoucScript` en
   `apps/web/nuxt.config.ts`), que lee las mismas claves que escribe el store
   (`user_theme`, `user_palette`) y, en las pantallas públicas (login, OTP,
   legales), sigue `prefers-color-scheme` con la paleta Neutro.
5. La ruta de migración a SSR/hybrid, si alguna vez hace falta, es
   `routeRules` (no un cambio de framework).

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| SSR o híbrido (Nuxt renderizado en servidor) | Descartado en `docs/PRD-v4.md` §11.2 (D-v4-1): la app está 100% detrás del login salvo tres páginas legales, no hay requisito SEO ni de first-paint server-rendered, y el núcleo interactivo (timer en vivo, websocket, kanban con optimistic UI, `localStorage`) es client-only. SSR agregaría superficie de hydration bugs y una doble implementación del fetching. La decisión queda registrada como **reversible**: "SPA elegido; re-evaluar en Fase 3 si hay requisito SEO/first-paint. `routeRules` es la ruta de migración" (§17). |
| Pre-renderizar (prerender) de las páginas legales | `docs/PRD-v4.md` §11.2 lo deja explícito como paso futuro: "Las páginas legales se sirven como SPA con contenido markdown versionado en el bundle; si SEO legal se vuelve requisito, se prerrenderizan en Fase 3 sin tocar la app." Hoy no se hace. |
| Cambiar de framework (Octane/tsrx, lo que `openspec/config.yaml` todavía describe con D-SA1…D-SA9) | La consolidación del 2026-12-08 (`a3fd249`, "refactor!: consolidate the three frontends into apps/web") lo dejó atrás; `apps/web/package.json` ya no depende de Octane. El cambio no se registró como decisión de ADR: no hay discusión explícita en el repo, solo el commit y las decisiones **D-v5-1…D-v5-9** de `docs/PRD-v5.md` que reescriben el stack de UI. |
| Mantener SSR y duplicar el fetching (servidor + cliente) | No hay registro de una discusión; el motivo que sí está escrito es el de §11.2 (doble implementación del fetching "sin beneficio de producto"). |

## Consecuencias

- **Good:**
  - **No hay hydration ni doble fetching**: una sola implementación de la
    obtención de datos, en el cliente.
  - El timer, el kanban con optimistic UI y las preferencias persistidas en
    `localStorage` funcionan sin adaptaciones.
  - Nuxt conserva el dev server, los módulos, los auto-imports acotados y
    DevTools: la SPA no es "Vue pelado".
  - La ruta de salida está identificada y no obliga a rehacer la app:
    `routeRules`.
- **Bad:**
  - **No hay SEO ni first-paint de servidor**: las tres páginas legales no
    están indexables mientras no se prerrendericen.
  - El tema y la paleta se aplican **desde un script en línea** antes del
    primer paint (`antiFoucScript`); sin él habría un flash del tema
    equivocado. El script tiene su propio manejo de fallo (un `localStorage`
    bloqueado no detiene el paint).
  - `pages: true` sin carpeta `app/pages/` es una configuración que se lee como
    contradictoria: el comentario de `apps/web/nuxt.config.ts` explica que es
    obligatorio y qué se rompe si se apaga.
  - El tiempo real previsto (**D-v5-4**, SSE sobre `/events`) **no está
    implementado** en `340e51f`: no hay ninguna ruta `/events` en el
    composition root (`apps/api/src/http/composition-root.ts`) ni ningún
    `EventSource` en `apps/web`.
- **Follow-ups:**
  - `openspec/config.yaml` sigue declarando el frontend de Octane con las
    decisiones **D-SA1…D-SA9**: es documentación de stack desactualizada, y el
    `check` de docs la va a marcar.
  - La tabla de rutas y el middleware quedan atados al módulo `pages`: una
    actualización de Nuxt que cambie `isPagesEnabled()` rompería el ruteo
    entero sin que ninguna test lo detecte (la regresión está descrita en el
    propio comentario de `nuxt.config.ts`).

## Features afectadas

auth, tasks, projects, clients, finance, time, schedules, config — todas las de
frontend. El impacto directo de la SPA es transversal: login/OTP, timer,
kanban de tareas y persistencia de preferencias.

## Open questions

- Fecha y responsable de la aprobación de D-v4-1: no hay registro más allá del
  PRD (`owner: TBD`).
- ¿Se prerrenderizan las páginas legales en Fase 3, o se acepta que no sean
  indexables? `docs/PRD-v4.md` §11.2 lo deja como decisión futura sin fecha
  (`owner: TBD`).
- ¿Cuándo se implementa el SSE de **D-v5-4** (`/events`) y qué pasa con el
  "websocket" que PRD-v4 todavía menciona en el stack? No hay registro de la
  fecha (`owner: TBD`).
- ¿Se actualiza `openspec/config.yaml` (bloque `stack.frontend`, decisiones
  **D-SA1…D-SA9**) para reflejar el frontend Nuxt 4? Es un archivo fuera de las
  superficies de esta tarea (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
