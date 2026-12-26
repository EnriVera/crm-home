---
name: xstate
description: "Trigger: xstate, state machine, finite state machine, fsm, setup, createActor, fromPromise, waitFor, actor, snapshot, transitions, guards, actions. XState v5 state machines in the CRM-Home frontend (apps/web, Nuxt 4 + Vue 3.5) and API (apps/api). Use when modeling a workflow with discrete states (auth flow, OTP, kanban reorder, timer, side effects) or debugging state transitions / actor lifecycle."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.0"
---

# Xstate

## Activation Contract

Activate when modeling a domain workflow as a finite state machine, when
debugging actor transitions or a stuck state, or when wiring an existing
xstate machine into a Vue composable. XState is the chosen base for any
non-trivial state with branching transitions — do not hand-roll a state
machine with a pile of refs when xstate already provides the invariants.

**The Octane app is gone.** There is no `.tsrx` and no `@octanejs/xstate`
adapter in use; the rules below describe the Vue + plain-actor pattern the
surviving app uses.

## Status in the surviving repo

- `xstate@5.32.6` is a dependency of `apps/web` (and of `apps/api`).
- The machine lives in `apps/web/app/machine/timer.ts` — pure TypeScript,
  no Vue, no orpc. It models the TIMER STATE, not the server's: the `start`
  instant comes from the server and the browser recalculates the elapsed
  from it, so closing the browser does not lose time.
- The actor is created and subscribed in
  `apps/web/app/shared/composables/use-timer.ts`.
- The tests are `apps/web/tests/unit/timer-machine.test.ts` (headless actor)
  and `apps/web/tests/unit/use-timer.test.ts` (the composable).

## Hard Rules

- **v5 only**: `setup({ types, actors, guards, actions }).createMachine({...})`
  is the canonical shape. v4 `Machine({...})` is NOT supported by the deps
  (`xstate@5.32.6`). v5 inference is strict — declare `types.context` and
  `types.events` in `setup()` so `assign` / `guard` callbacks see the right
  shapes without explicit generics.
- **No framework adapter is installed.** There is no `@xstate/vue` in
  `apps/web/package.json`; the composable subscribes to the actor by hand
  and keeps the snapshot in a `shallowRef` (the snapshot is not reactive for
  Vue). Keep that shape unless you also add the adapter as a dependency.
- **Pure machine + thin consumer**: the machine module is pure TS and
  exports the machine; the consumer (a composable) owns the actor. Do not
  import Vue inside a machine module, and do not create the actor inside
  the machine module.
- **`onError` on `invoke` is mandatory for any RPC-backed actor**. Without
  it, a thrown error kills the actor silently and the state machine stays
  in `submitting` forever. Pattern:

  ```ts
  invoke: {
    src: "verifier",
    input: ({ context }) => ({ code: context.code }),
    onDone: [...],
    onError: {
      target: "error",
      actions: assign({ attemptsRemaining: ({ context }) => context.attemptsRemaining - 1 }),
    },
  }
  ```

- **Context holds data, states are categorical**. Constants like
  `OTP_MAX_ATTEMPTS` and `OTP_CODE_LENGTH` live in the context (data),
  not as transition string literals.
- **`waitFor(actor, predicate)` over polling `getSnapshot`** when awaiting
  a transition from outside the machine. It is the only public v5 API that
  resolves when the actor leaves the current state — polling misses
  intermediate transitions and races with re-renders.
- **`guard` callbacks receive `{ context, event }`**, not positional args.
  Same for `assign` actions.

## Decision Gates

| Need | Action |
| ------ | -------- |
| Discrete state with branching transitions | XState v5 `setup().createMachine()` — see `apps/web/app/machine/timer.ts` for the canonical reference. |
| RPC-backed side effect from a state | `invoke: { src: fromPromise(...), input: ..., onDone, onError }`. Always define `onError` (see Hard Rules). |
| Stateless UI (loading/error/empty/data) | A composable with plain refs — do NOT pull in xstate for trivial states. |
| Persist state across page reloads | xstate v5 has a `persistence` plugin; check the official docs. Today the timer is rebuilt from the server on every load, which is the source of truth. |
| Visualize the machine | Use <https://stately.ai/registry/editor> — paste the machine JSON. Not installed locally; treat as a reference tool. |
| Need React hooks (useMachine) | Wrong adapter — this is a Vue app. Use the pure actor + `actor.subscribe` pattern. |

## Execution Steps

### Module layout

```text
apps/web/app/machine/<feature>.ts        # pure TS — the machine + its types
apps/web/tests/unit/<feature>-machine.test.ts  # vitest — headless actor tests
```

The machine module is pure TS (no Vue, no orpc imports). The composable in
`apps/web/app/shared/composables/use-<feature>.ts` owns the actor and
exposes the state the screen needs.

### The machine (canonical)

```ts
import { assign, setup } from "xstate";

export interface MyContext {
  run: MyRun | null;
  elapsed: number;
}

export type MyEvent =
  | { type: "START"; run: MyRun }
  | { type: "STOPPED"; run: MyRun };

export const myMachine = setup({
  types: {
    context: {} as MyContext,
    events: {} as MyEvent,
  },
  guards: {
    hasRun: ({ event }) => event.type === "SYNC" && event.run !== null,
  },
  actions: {
    setRun: assign(({ event }) => ({ run: event.run })),
  },
}).createMachine({
  id: "my",
  initial: "idle",
  context: { run: null, elapsed: 0 },
  states: {
    idle: { on: { START: { target: "running", actions: "setRun" } } },
    running: { on: { STOPPED: { target: "idle" } } },
  },
});
```

### The composable that drives it

```ts
import { createActor } from "xstate";
import { shallowRef } from "vue";
import { myMachine } from "~/machine/my";

const actor = createActor(myMachine);
actor.start();

// The snapshot is not reactive for Vue: keep it in a ref and update it on
// every transition.
const snapshot = shallowRef(actor.getSnapshot());
actor.subscribe((next) => {
  snapshot.value = next;
});
```

The view then reads `snapshot.value.context.*` and `snapshot.value.matches("running")`
through computeds.

### Testing

- `bun run test` in `apps/web` (vitest) — headless actor tests: spawn the
  actor, send events, assert `getSnapshot().value` and the context.
- Cover all `onDone` branches of `invoke` (success, expected-error, throw).
- Cover `onError` explicitly — a thrown error must transition to the error
  state and decrement the attempt counter.

## Output Contract

When adding an xstate machine to CRM-Home:

- The machine lives in `apps/web/app/machine/<feature>.ts` as pure TS and
  exports the machine plus its context/event types.
- The actor is created by the composable, never by the machine module.
- Every `invoke` defines `onError` — no silent actor death.
- `setup().types.context` and `setup().types.events` are declared so
  callbacks infer correctly.
- A headless test covers the transitions and the `onError` branch.

## References

- <https://stately.ai/docs/xstate> — official v5 docs (machines, actors,
  guards, actions, persisted state).
- <https://stately.ai/docs/migration> — v4 → v5 migration guide (no `Machine`
  constructor, new `setup` API).
- `apps/web/app/machine/timer.ts` — the canonical example in this repo.
- `apps/web/app/shared/composables/use-timer.ts` — how the actor is driven
  and subscribed in Vue.
