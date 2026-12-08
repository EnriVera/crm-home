---
name: zag
description: "Trigger: zag, zagjs, @zag-js, pin-input, otp-input, OTP input, UI state machine, vendor wrapper. Zag.js UI primitives for the CRM-Home Vue frontend (apps/web, Nuxt 4 + Vue 3.5). Use when adding a Zag component, when wiring a state-machine-driven UI primitive, or when touching the OTP input vendor wrapper."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.0"
---

# Zag

## Activation Contract

Activate when adding a new Zag UI component to the CRM, when debugging a
vendor wrapper under `apps/web/app/shared/vendor/`, or when wiring a Zag
state machine into a Vue component. Zag is the chosen base for UI primitives
that need state-machine-driven accessibility (OTP, accordion, dialog,
combobox, etc.) — do not hand-roll the same behavior with a pile of refs.

**The Octane app is gone.** There is no `@octanejs/zag`, no `.tsrx` and no
`octane` runtime in this repository anymore; the only frontend is `apps/web`
(Nuxt 4 + Vue 3.5). The Octane adapter and the `.tsrx` rules that used to
live here are history.

## Status in the surviving app

- The `@zag-js/*` packages are declared in `apps/web/package.json`:
  `@zag-js/vue`, `@zag-js/pin-input` and `@zag-js/date-picker`, all
  `1.44.0`.
- **No module imports them today.** `apps/web/app/shared/vendor/` holds
  `dnd/`, `icons/`, `orpc/`, `otp-input/`, `richtext/` and `toast/` — there is
  no `zag/` folder.
- The OTP input the app ships (`apps/web/app/shared/vendor/otp-input/OtpInput.vue`)
  is plain Vue: it was rewritten without `@zag-js/pin-input` because the
  machine integration had race conditions between the paste handler, the
  internal paste support and the watch on `api` — paste and typing were
  unreliable.

So: this skill is the recipe for adding a Zag wrapper, not a map of code
that already exists.

## Hard Rules

- **Vue adapter only**: `import { useMachine, normalizeProps } from "@zag-js/vue"`.
  The React adapter (`@zag-js/react`) does not belong in a Vue app.
- **Version pin is exact**: `@zag-js/<pkg>` and `@zag-js/core` MUST share the
  same minor. Today: `1.44.0`.
- **Id is stable**: pass a deterministic `id` to `useMachine` (e.g.
  `"otp-input"`). Generated DOM ids and ARIA references depend on it.
  Different `id` per page is OK, but it must be deterministic across
  SSR + hydration.
- **Vendor wrapper rule**: only a wrapper under
  `apps/web/app/shared/vendor/<tool>/` imports the Zag package. Consumers
  import from the wrapper only. The wrapper re-exports a stable props
  contract — internal machine/wrapper can swap without breaking callers.
  `apps/web/eslint.config.ts` enforces it: `@zag-js/*` is a restricted import
  everywhere outside `app/shared/vendor/**`.
- **No `type="number"` for numeric inputs** — use `type="numeric"`
  (pin-input), `inputMode="numeric"`, `pattern="[0-9]*"`. Preserves
  leading zeros and lets the machine handle paste/backspace.
- **`onComplete` over `onChange`** for finished-input events: zag
  pin-input fires `onValueComplete({ valueAsString })` only when all
  cells are filled. Do not reimplement completion detection.

## Decision Gates

| Need | Action |
| ------ | -------- |
| Add a new UI primitive (combobox, dialog, accordion, etc.) | Check `https://zagjs.com/llms-<framework>.txt` for the machine API. Create a wrapper under `apps/web/app/shared/vendor/zag/<name>/` with a stable props contract. |
| A vendor wrapper exists for the component | Import from the wrapper only — never from `@zag-js/<pkg>` directly in app code. |
| Component is simple, no state machine needed | Use a regular Vue molecule — do not pull in Zag for trivial UI. |
| Pinning or version conflict | Run `bun pm ls @zag-js/core` from repo root. Mismatched duplicates = the version pin was violated; align to a single minor. |
| SSR hydration mismatch on a wrapper | Wrapper must render identical DOM in SSR + first client paint. Guard with `typeof window !== "undefined"`. |

## Execution Steps

### Wrapper structure (canonical)

```text
apps/web/app/shared/vendor/zag/<name>/
├── <Name>.vue      # the wrapper component
├── <name>-props.ts # pure map: public props → zag machine props
└── README.md       # provenance, version pin, contract stability note
```

The wrapper has TWO modules of code (component + props mapper) and a
README documenting the version pin and contract stability. Keep both
small. The mapper is plain `.ts` (testable headless); the component is a
Vue SFC.

### Component shape

```vue
<script setup lang="ts">
import * as machine from "@zag-js/<pkg>";
import { useMachine, normalizeProps } from "@zag-js/vue";
import { computed } from "vue";
import { toMachineProps } from "./<name>-props";

const props = defineProps<{ /* component-specific */ }>();
const [state, send] = useMachine(machine.machine(toMachineProps(props)));
const api = computed(() => machine.connect(state, send, normalizeProps));
</script>

<template>
  <div v-bind="api.getRootProps()">
    <!-- spread api.getXProps() onto each part; data-* drives styling -->
  </div>
</template>
```

### Props mapper shape

```ts
import type { Props as MachineProps } from "@zag-js/<pkg>";
import type { <Name>Props } from "./<Name>.vue";

export function toMachineProps(props: <Name>Props): MachineProps {
  return {
    id: "stable-id",
    // map only the fields the machine understands;
    // local-only props (class names, i18n labels) stay on the component
  };
}
```

### Styling

Zag emits `data-part`, `data-state`, `data-invalid`, `data-disabled`,
`data-complete`, `data-focus` on each element. Style via CSS selectors
(`[data-part="root"][data-state="open"]`) or Tailwind variants
(`data-[invalid]:border-error`). Do NOT add a local ref to mirror state
for styling — read it from the DOM via the data attributes. Colors come
from the tokens in `apps/web/app/assets/css/tokens.css`.

### Testing

- Map pure props: `bun test <name>-props.test.ts` — no DOM.
- Skip e2e tests of the machine itself (covered by Zag's upstream
  suite). Test the wrapper's contract: defaults, disabled, invalid,
  onComplete fires once with the full string.

## Output Contract

When adding a Zag wrapper to CRM-Home:

- Two files under `apps/web/app/shared/vendor/zag/<name>/`: the `.vue`
  component and the pure `.ts` props mapper, plus a README.md with the
  version pin and the contract.
- Wrapper contract (`<Name>Props`) is the public API — internal
  Zag props are an implementation detail.
- Consumer code imports the wrapper, never `@zag-js/*` directly.
- Pin version documented in README. Mismatched `@zag-js/core` copies
  are a bug; flag and fix.

## References

- <https://zagjs.com/llms-vue.txt> — authoritative API dump for the Vue
  adapter (per machine: install, anatomy, usage, methods, data attributes,
  keyboard a11y).
- `.agents/skills/zag/SKILL.md` and `.agents/skills/zag/llms-vue.txt` — the
  full CRM-Home Zag conventions and the Vue 3 API dump.
- `apps/web/app/shared/vendor/otp-input/OtpInput.vue` — the OTP wrapper that
  exists today, and the reason the Zag pin-input was dropped.
