---
name: zag
description: Builds headless UI primitives in Vue 3 using the Zag.js state machines. Triggers on "zag", "useMachine", "normalizeProps", "@zag-js", "pin-input", "dialog", "popover", "date-picker", "select", "menu", "tabs", "checkbox", "switch", "tooltip", "accordion", "headless primitive", or any task that needs a behavior-rich UI primitive wired to a state machine. A Zag wrapper belongs in apps/web/app/shared/vendor/zag/ and is the only place allowed to import @zag-js/vue and @zag-js/*.
user-invocable: false
allowed-tools: Read(apps/web/app/shared/vendor/**), Bash(bun add @zag-js/*@1.44.0)
---

# Zag.js (Vue 3) — CRM-Home

Zag.js is the headless primitives layer available to the Vue frontend
(`apps/web`, a Nuxt 4 + Vue 3.5 SPA). Each component is a **state machine**
exported as `*.machine(input).connect().send(...)` style, plus a `*.anatomy`
of DOM parts, plus a `*.props` factory for partial inputs. The Vue 3
integration is `@zag-js/vue` (a thin adapter) and the `useMachine` hook runs
the machine and returns a reactive API.

**Status in this repo:** the `@zag-js/*` packages are declared in
`apps/web/package.json` (`@zag-js/vue`, `@zag-js/pin-input` and
`@zag-js/date-picker`, all `1.44.0`), but **no module imports them today**.
The wrapper directory `apps/web/app/shared/vendor/` holds `dnd/`, `icons/`,
`orpc/`, `otp-input/`, `richtext/` and `toast/` — there is no `zag/` folder.
Read this skill as the recipe for adding a Zag wrapper, not as a description
of code that already exists.

Zag was picked in this product as the replacement for `reka-ui`,
`@floating-ui/vue`, `vaul-vue`, `@vuepic/vue-datepicker` and
`@internationalized/date`; none of those packages is a dependency of
`apps/web` today, so that mapping is the rationale behind the choice, not a
list of packages to uninstall.

The shadcn-vue preset (luma / zinc / green / roboto / phosphor / large /
solid / bold) still applies at the styling layer; `apps/web/components.json`
defines the shadcn CLI behavior, but the primitives that ship today are the
hand-written vendor wrappers (`otp-input`, `richtext`, `dnd`), not Zag
machines.

## The three layers

1. **Machine layer** — `@zag-js/<component>` exports `anatomy`, `machine`,
   `props`, `splitProps`, `connect`. One machine per primitive; no
   framework dependencies in this layer.
2. **Framework adapter** — `@zag-js/vue` exports `useMachine`,
   `normalizeProps`, `mergeProps`, `useSyncExternalStore`. The adapter
   turns the machine into reactive Vue 3 state.
3. **Vendor wrapper** — `apps/web/app/shared/vendor/zag/` would be the only
   place in the app allowed to import both layers. It exposes a small surface
   (a `useZag` composable per component, plus the helpers) that the rest of
   the app imports. Lint-enforced by `apps/web/eslint.config.ts`: `@zag-js/*`
   is a restricted import outside `app/shared/vendor/**`.

## The Vue 3 use pattern (every component looks like this)

```ts
// inside apps/web/app/shared/vendor/zag/<component>/<Component>.vue
import * as zag from "@zag-js/<component>";
import { useMachine, normalizeProps } from "@zag-js/vue";
import { computed } from "vue";

const props = defineProps<{ /* component-specific */ }>();

const [state, send] = useMachine(zag.machine({ id: useId(), /* props */ }));
const api = computed(() => zag.connect(state, send, normalizeProps));

// in template:
//   <div v-bind="api.getRootProps()">
//     <input v-bind="api.getInputProps({ index: 0 })" />
//   </div>
```

Three things to know:

1. **`useMachine(machine(input))`** — pass the result of the machine
   factory, not the factory itself. The machine has an `id` requirement
   for DOM scoping; pass `useId()` from Vue.
2. **`connect(state, send, normalizeProps)`** — returns the imperative
   API (root props, item props, callbacks). The `normalizeProps` helper
   is the third arg, not optional.
3. **`splitProps(api)`** — when the API has many parts and you only need
   some in a child component, `splitProps` returns each part as a
   separate object so Vue's reactivity tracks them individually.

## The declared packages (PRD-v3 §3.1)

`apps/web/package.json` declares these, at `1.44.0`:

| Package | Version | Declared for |
| --- | --- | --- |
| `@zag-js/vue` | 1.44.0 | Framework adapter |
| `@zag-js/pin-input` | 1.44.0 | the OTP screen (the pin-input wrapper was dropped, see below) |
| `@zag-js/date-picker` | 1.44.0 | Schedule date filters, task due dates |

No other `@zag-js/*` package is declared. To add one, install it at the
same version (1.44.0), add a vendor wrapper file under
`apps/web/app/shared/vendor/zag/<component>/`, and make sure the import
stays inside `app/shared/vendor/**` (the eslint guard covers `@zag-js/*`).

## Styling — keep the tokens rule

Zag does not ship styles. Every machine's `api.get*Props()` returns
**behavioral** props (id, role, aria-*, data-*, event handlers). The
class names and visual styling are applied separately, using the
existing `cn()` utility and the design tokens in
`apps/web/app/assets/css/tokens.css`. The pattern is:

```vue
<button
  v-bind="api.getTriggerProps()"
  :class="cn(
    'inline-flex h-10 items-center justify-center rounded-md px-3 text-sm font-medium',
    'bg-accent text-accent-fg hover:bg-primary-700',
    api.open && 'bg-primary-700',
  )"
>
  <slot />
</button>
```

Never use raw hex / zinc-* literals in a Zag wrapper. Always go through
the tokens.

## The OtpInput in the app today

`apps/web/app/shared/vendor/otp-input/OtpInput.vue` is the OTP input the
login screens use. It is **plain Vue, not Zag**: it was rewritten without
`@zag-js/pin-input` because the machine integration had race conditions
between the paste handler, the internal paste support and the watch on
`api` — paste and typing were unreliable.

What it does instead:

- Six `<input>` cells driven by a local `cells` ref; typing a digit fills the
  focused cell and auto-advances, backspace clears and steps back.
- Paste strips non-digits and fills the cells left to right.
- ArrowLeft / ArrowRight move between cells.
- `"complete"` fires when the joined value parses as `OtpDigits` from
  `@crm/contract/auth`, which keeps the leading zeros (PRD-v2 §8.1).

If you ever reintroduce a Zag pin-input, wrap it in
`apps/web/app/shared/vendor/zag/pin-input/` and keep the same public props
(`modelValue`, `length`, `disabled`, `autoFocus`, `invalid`) plus the
`complete` event, so the login screens do not change.

## The wrong / right way

Wrong:

```ts
// inside an organism in app/ui/
import { useMachine, normalizeProps } from "@zag-js/vue"; // ❌ blocked by lint
import * as pinInput from "@zag-js/pin-input";              // ❌ blocked by lint
```

Right:

```ts
// inside an organism in app/ui/
import { OtpInput } from "~/shared/vendor/otp-input";        // ✅
```

## Reference

- `llms-vue.txt` in the `.agents/skills/zag/` directory is the full Zag.js
  Vue 3 documentation (29 kB, one section per primitive, each with the
  machine, the props, the anatomy, the connect API, and the
  framework-agnostic and Vue-specific usage examples). Read it with
  `read` when wiring a new primitive; the SKILL has the conventions
  for CRM-Home, the file has the API.
- The machines are statecharts; their connect API mirrors the
  anatomy 1:1 (e.g. `pin-input` has `getRootProps`, `getInputProps`,
  `getLabelProps`, `getHiddenInputProps`). The `splitProps` helper
  divides the API into per-part objects for clean composition.
