# Stack del frontend: PrimeUI Pro y TanStack en `apps/web`

> Cómo se usan y se implementan en esta app las librerías decididas el 2026-12-25. Las
> reglas visuales están en `DESIGN.md` (§6.7 mapa de componentes, §7.2
> micro-interacciones); la decisión de producto, en `PRODUCT.md` (Stack). Este documento
> no reescribe `docs/PRD-v4.md` §11.1: lo actualiza con una nota fechada.
>
> **Estado:** nada de esto está instalado ni cableado en `develop`. Los fragmentos de
> código son **bocetos**: muestran la forma, no son API verificada. Todo lo marcado
> "verificar en la documentación oficial" debe comprobarse en la página citada antes de
> escribir código.

## 1. Qué hay hoy

| Área | Hoy en `apps/web` | Objetivo |
| --- | --- | --- |
| Datos del servidor | `@tanstack/vue-query` 5.104.1 y `@orpc/tanstack-query` 1.15.4 instalados, **sin uso**: los adapters de `app/infrastructure/<contexto>/` llaman al cliente oRPC (`app/shared/vendor/orpc/`) | TanStack Query sobre oRPC |
| Colecciones cliente | no existen | TanStack DB |
| Estado de UI | Pinia 4.1.0: `app/stores/auth.ts`, `app/stores/sidebar.ts`, `app/stores/theme.ts`; `app/plugins/auth.ts` depende del plugin `pinia` | TanStack Store |
| Flujos con estados | XState 5.32.6 (`app/machine/timer.ts`) | XState, sin cambio |
| Tablas | `app/ui/molecules/record-list.vue`, `record-row.vue` | PrimeUI Pro DataGrid |
| Tablero | `app/ui/organisms/kanban-board.vue` sobre `app/shared/vendor/dnd/` (`vue-draggable-plus`) | PrimeUI Pro Task Board |
| Texto rico | `app/shared/vendor/richtext/RichTextEditor.vue` (Tiptap 2) | PrimeUI Pro Text Editor |
| Calendario, Timeline | no existen | PrimeUI Pro Scheduler, Gantt |
| Gráficos | SVG/CSS a mano: `finance-bars.vue`, `time-donut.vue`, `time-rail.vue` | TanStack Charts |
| Íconos | Keyline vendorizado en `app/shared/vendor/icons/` | sin cambio |

## 2. Regla de wrappers

Sigue vigente (PRD-v4 §10.3, §11.4): ninguna librería de terceros se importa desde la
lógica de negocio ni desde `app/domain/`. Cada herramienta vive en
`apps/web/app/shared/vendor/<tool>/` y re-exporta una superficie estrecha, como hoy
`icons/`, `toast/`, `dnd/`, `richtext/`, `otp-input/` y `orpc/`
(`app/shared/vendor/README.md`, que hoy solo lista `icons/` y `toast/`).

`apps/web/eslint.config.ts` lo hace cumplir con dos listas: `thirdPartyUiPackages`
(solo dentro de `app/shared/vendor/`) y `frameworkPackages` (fuera de `app/domain/`).
Cada paquete nuevo se suma a la lista que le toca:

| Paquete | Lista | Wrapper |
| --- | --- | --- |
| `@primeui/vue-datagrid`, partes copiadas `@ui/datagrid` | `thirdPartyUiPackages` | `app/shared/vendor/datagrid/` |
| Scheduler, Gantt, Task Board, Text Editor (paquetes por verificar) | `thirdPartyUiPackages` | `app/shared/vendor/scheduler/`, `gantt/`, `taskboard/`, `texteditor/` |
| `@primeui/license-manager` | `thirdPartyUiPackages` | solo `app/plugins/primeui-license.ts` |
| TanStack Charts | `thirdPartyUiPackages` | `app/shared/vendor/charts/` |
| `@tanstack/vue-db`, `@tanstack/query-db-collection` | `frameworkPackages` | colecciones en `app/infrastructure/<contexto>/` |
| `@tanstack/vue-store` | `frameworkPackages` | stores en `app/stores/` |

## 3. Capas de estado

| Capa | Herramienta | Qué guarda | Dónde |
| --- | --- | --- | --- |
| Server state | TanStack Query | Respuestas de oRPC, caché, invalidación | `app/infrastructure/<contexto>/` |
| Colecciones cliente | TanStack DB sobre Query | Entidades normalizadas, joins entre entidades (tarea + cliente + tipo), escrituras optimistas | `app/infrastructure/<contexto>/` |
| Estado de UI | TanStack Store | Sidebar, tema, sesión, filtros, selección | `app/stores/` |
| Flujos | XState | Timer, auth, wizards (Setup) | `app/machine/` |

Reglas:

- Un dato del servidor nunca se copia a un Store: se lee de Query o de DB.
- DB se usa cuando hay joins entre entidades o escrituras optimistas; una lectura simple
  queda en Query.
- El websocket solo invalida claves de Query (PRD-v4 §11.1), no escribe datos.
- `app/domain/` no conoce ninguna de estas librerías.

## 4. TanStack Query

- **Paquetes:** `@tanstack/vue-query` y `@orpc/tanstack-query` (ya instalados).
- **Plugin Nuxt** (boceto), `app/plugins/vue-query.ts`:

  ```ts
  // Boceto
  import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

  export default defineNuxtPlugin((nuxtApp) => {
    const queryClient = new QueryClient();
    nuxtApp.vueApp.use(VueQueryPlugin, { queryClient });
  });
  ```

- **Utilidades oRPC:** `createTanstackQueryUtils(client)` de `@orpc/tanstack-query`
  expone por procedimiento `.queryOptions()`, `.mutationOptions()` y `.key()`. Se crean
  en `app/shared/vendor/orpc/` junto al cliente y se re-exportan desde su `index.ts`.

  ```ts
  // Boceto: la forma exacta del input, verificar en la documentación oficial de oRPC
  const tasksQuery = useQuery(orpcQuery.tasks.list.queryOptions({ input: { projectId } }));
  const save = useMutation(orpcQuery.tasks.update.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orpcQuery.tasks.key() }),
  }));
  ```

- La clave de caché es la ruta del procedimiento + el input (PRD-v4 §11.1).

## 5. TanStack DB

- **Paquetes:** `@tanstack/vue-db` y `@tanstack/query-db-collection`. **Estado: RC,
  pre-1.0.**
- **Colección sobre Query:** `createCollection(queryCollectionOptions({ … }))`, con la
  función de consulta llamando a oRPC y los handlers `onInsert`, `onUpdate` y
  `onDelete` que persisten el cambio; si el handler lanza, la escritura optimista se
  revierte.
- **Lectura:** `useLiveQuery` devuelve resultados reactivos de una consulta sobre una o
  varias colecciones (joins).
- **Escritura:** `collection.insert`, `collection.update`, `collection.delete`.

```ts
// Boceto: nombres de opciones y firmas, verificar en la documentación oficial
export const taskCollection = createCollection(
  queryCollectionOptions({
    queryKey: orpcQuery.tasks.key(),
    queryFn: () => callTasks.list({}),
    queryClient,
    getKey: (task) => task.id,
    onUpdate: async ({ transaction }) => {
      // persistir con oRPC; si lanza, la escritura optimista se revierte
    },
  }),
);
```

Uso previsto: lista de tareas con cliente, tipo y estado resueltos (DataGrid), tarifa
por cliente (ingresos ÷ horas), edición en celda del DataGrid, movimiento de tarjetas en
el Task Board.

## 6. TanStack Store

- **Paquete:** `@tanstack/vue-store`. **Estado: alpha.**
- **API documentada** (por nombres de archivo del adapter Vue): `useStore`,
  `useSelector`, `useAtom`; núcleo `createStore`, estados derivados y `batch`. Firmas:
  verificar en la documentación oficial.
- **Migración de Pinia** (trabajo de implementación, contradice PRD-v4 §11.1 y la
  decisión posterior manda):
  - `app/stores/auth.ts` (sesión; lo lee `app/plugins/auth.ts`, que hoy declara
    `dependsOn: ["pinia"]`);
  - `app/stores/sidebar.ts` (ancho y colapso del sidebar);
  - `app/stores/theme.ts` (tema; el Objetivo quita las paletas, `DESIGN.md` §2.3).
  - Al final se quitan `pinia` y `@pinia/nuxt` de `apps/web/package.json` y de
    `frameworkPackages`, y se ajustan las pruebas de los tres stores.

```ts
// Boceto: verificar en la documentación oficial
export const sidebarStore = createStore({ width: 248, collapsed: false });
const collapsed = useSelector(sidebarStore, (s) => s.collapsed);
```

## 7. TanStack Charts

- **Paquetes:** núcleo `@tanstack/charts`; adapter Vue en la carpeta `vue-charts` del
  repositorio (nombre npm: verificar en la documentación oficial). Renderizador SVG o
  Canvas opcional. **Estado: alpha, pre-1.0.**
- **Alcance:** todo gráfico de la app: Dashboard (Income vs expenses, Hours tracked,
  Time by type, Balance by account), Incomes (by month, by client), Timer (Time by
  type, línea del día si se expresa como gráfico) y cualquier gráfico futuro.
- **Wrapper:** `app/shared/vendor/charts/` expone componentes de la app (barras, dona,
  línea) que reciben series ya calculadas por el dominio y aplican `DESIGN.md` §6.6:
  tokens de color, una serie por moneda, un eje, tooltip en hover y en
  `focus-visible`, cada marca alcanzable por teclado.
- Usar el renderizador SVG: el requisito de foco por marca no se cumple sobre Canvas
  sin trabajo extra.
- Reemplaza a `finance-bars.vue`, `time-donut.vue` y `time-rail.vue`; las pruebas que
  fijan su accesibilidad se trasladan al wrapper.

## 8. PrimeUI Pro for Vue

Referencia operativa: `.agents/skills/primeui-pro/SKILL.md`.

- **DataGrid:** `@primeui/vue-datagrid` (solo ESM, Vue ≥ 3.5, sin dependencia de
  PrimeVue).
- **Estilos:** `@primeui/datagrid-style`, `themes/default.css` y luego `style.css`; con
  capas de cascada, `style.layered.css` y `@layer theme, base, primeui.datagrid,
  components, utilities;` en `app/assets/css/main.css`.
- **Licencia:** `@primeui/license-manager`, `registerLicense({ datagrid: '…' })` antes
  del montaje, en `app/plugins/primeui-license.ts`; nunca en `nuxt.config.ts` ni en el
  servidor. Sin clave, la grilla muestra un banner. La clave entra por
  `runtimeConfig.public` desde una variable de entorno, no en el repo.
- **Piezas Tailwind:** `npx -y @primeui/cli add datagrid --framework vue --ui tailwind
  --output-dir <dir>` copia las piezas (alias `@ui/datagrid`). Necesitan
  `tailwindcss-primeui`, `@primeuix/themes` y `@primeicons/vue`. Se usan las piezas
  Tailwind, no PrimeOne. `<dir>` es `apps/web/app/shared/vendor/datagrid/ui/`.
- **Tokens:** los `--p-data-grid-*` se mapean a los tokens de `DESIGN.md` §2 (fondo
  `surface`, filas 56 px, separador `line`, hover `hover`, selección `selected`, foco
  `focus`, radio 5 px, texto 16 px).
- **Íconos:** los PrimeIcons de las piezas copiadas se reemplazan por Keyline
  (`app/shared/vendor/icons/`); `@primeicons/vue` no entra fuera de ese reemplazo.
- **Otras familias:** Scheduler (`/scheduler`), Gantt (`/gantt`), Task Board
  (`/taskboard`), Text Editor (`/texteditor`); nombres de paquete npm por verificar en
  `/<familia>/getting-started/setup`.

## 9. Riesgos y conflictos

- **Madurez:** TanStack DB (RC), Store (alpha) y Charts (alpha) pueden cambiar de API.
  Versiones fijadas exactas en `apps/web/package.json` (sin `^`), actualización
  deliberada y leyendo el changelog; el wrapper limita el radio del cambio.
- **Licencia comercial** de PrimeUI Pro (prueba gratuita; precios en
  https://primeui.dev/pricing). **Abierto:** la clave de licencia, que debe proveer el
  dueño del producto.
- **Historia de PrimeVue:** se instaló, se tematizó y se quitó porque nadie la usaba
  (`apps/web/tests/unit/primevue-removal.test.ts`). Ese test prohíbe `@primeuix/themes`
  y `tailwindcss-primeui`, que las piezas Tailwind de PrimeUI Pro necesitan: se ajusta
  para seguir prohibiendo `primevue` y `@primevue/nuxt-module` y permitir las
  dependencias de PrimeUI Pro solo dentro de `app/shared/vendor/`.
- **Pinia en el stack bloqueado** (PRD-v4 §11.1, `PRODUCT.md`): reemplazado por TanStack
  Store por decisión del 2026-12-25.
- **Text Editor frente a Tiptap:** `RichTextEditor.vue` y sus pruebas de foco
  (`tests/unit/a11y-focus.test.ts`) se trasladan al nuevo wrapper; el HTML guardado
  debe seguir leyéndose (verificar el formato de salida del Text Editor).
- **Task Board frente a `vue-draggable-plus`:** el movimiento por teclado y el anuncio
  de `kanban-board.vue` (`DESIGN.md` §9) son requisito, no mejora.

## 10. Fuentes

Los hechos vienen de la documentación oficial y de los repositorios en GitHub
(2026-12-25); el servidor MCP de Context7 no estaba disponible en esta sesión. Del
índice de PrimeUI Pro se comprobaron las páginas de cada familia; las URLs de TanStack y
oRPC son los puntos de entrada de su documentación y conviene confirmarlas al
implementar.

- PrimeUI Pro for Vue: https://vue.primeuipro.dev/ · índice para LLM
  https://vue.primeuipro.dev/llms.txt · DataGrid
  https://vue.primeuipro.dev/datagrid/getting-started/setup y
  https://vue.primeuipro.dev/datagrid/getting-started/llms · precios
  https://primeui.dev/pricing
- TanStack Query (Vue): https://tanstack.com/query/latest/docs/framework/vue/overview
- oRPC + TanStack Query: https://orpc.unnoq.com/docs/integrations/tanstack-query
- TanStack DB: https://tanstack.com/db/latest/docs/overview ·
  https://github.com/TanStack/db
- TanStack Store: https://tanstack.com/store/latest/docs/overview ·
  https://github.com/TanStack/store
- TanStack Charts: https://github.com/TanStack/charts
