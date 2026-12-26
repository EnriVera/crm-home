import {
  computed,
  getCurrentScope,
  onScopeDispose,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from "vue";

/**
 * useKeymap: the keyboard layer of the app (F3, T7, S2).
 *
 * The product had one shortcut in the whole app and a user who comes
 * from Linear or GitHub expects a keyboard. The layer is a REGISTRY: a
 * shortcut declares its key, its modifiers, its handler, a human
 * description and the scope it lives in, and the sheet of `?` reads the
 * same registry. A second list of shortcuts would drift the first time
 * somebody adds one, and the sheet would teach a key that does nothing.
 *
 * Three contracts:
 * - a shortcut never steals a keystroke from a field being typed into,
 *   unless the binding says so (`allowInInput`);
 * - a shortcut of a scope only fires while that scope is active, so a
 *   shortcut of a drawer does not fire on the list behind it;
 * - an event the browser already handled (`defaultPrevented`) is left
 *   alone.
 */

/** The modifiers a binding can require. */
export type KeyModifier = "meta" | "ctrl" | "alt" | "shift";

/** The scope of a shortcut that fires everywhere. */
export const GLOBAL_SCOPE = "global";

/** A shortcut, as the surface that owns it declares it. */
export interface KeyBinding {
  /** `KeyboardEvent.key` of the shortcut ("n", "?", "ArrowUp"). */
  key: string;
  /** The modifiers that must be pressed; any other one blocks the match. */
  modifiers?: readonly KeyModifier[];
  /** Where the shortcut lives; `global` (the default) fires everywhere. */
  scope?: string;
  /** The human description the sheet of `?` lists. */
  description: string;
  handler: (event: KeyboardEvent) => void;
  /** Fire while a text field has focus. Off by default. */
  allowInInput?: boolean;
}

/** A binding inside the registry, with everything resolved. */
export interface RegisteredBinding {
  id: number;
  key: string;
  modifiers: readonly KeyModifier[];
  scope: string;
  description: string;
  allowInInput: boolean;
  handler: (event: KeyboardEvent) => void;
}

const MODIFIER_FLAGS = {
  meta: "metaKey",
  ctrl: "ctrlKey",
  alt: "altKey",
  shift: "shiftKey",
} as const satisfies Record<KeyModifier, keyof KeyboardEvent>;

const MODIFIER_LABELS: Record<KeyModifier, string> = {
  meta: "⌘",
  ctrl: "Ctrl",
  alt: "⌥",
  shift: "⇧",
};

const KEY_LABELS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  Enter: "Enter",
  Tab: "Tab",
  " ": "Espacio",
};

/** The inputs that are not typed into: a shortcut may fire on them. */
const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** One registry for the whole app: the shortcuts and the scopes alive. */
const registry = ref<RegisteredBinding[]>([]);
const activeScopes = ref<string[]>([]);
let nextId = 0;
let listening = false;

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  if (target.tagName !== "INPUT") return false;
  return !NON_TEXT_INPUTS.has((target as HTMLInputElement).type);
}

function matches(event: KeyboardEvent, binding: RegisteredBinding): boolean {
  if (typeof event.key !== "string") return false;
  if (event.key.toLowerCase() !== binding.key.toLowerCase()) return false;

  const wanted = new Set<KeyModifier>(binding.modifiers);
  // A printable character that needs shift ("?", "/") reports it through
  // the key itself, so its binding does not declare the modifier.
  const shiftIsPartOfTheKey =
    binding.key.length === 1 && !/^[a-z]$/i.test(binding.key);

  for (const modifier of Object.keys(MODIFIER_FLAGS) as KeyModifier[]) {
    const pressed = event[MODIFIER_FLAGS[modifier]];
    if (wanted.has(modifier)) {
      if (!pressed) return false;
    } else if (pressed && !(modifier === "shift" && shiftIsPartOfTheKey)) {
      return false;
    }
  }
  return true;
}

/**
 * The one listener of the layer.
 *
 * A binding claims the event by calling `preventDefault()`; until one
 * does, the layer keeps looking. That is what lets a surface that ignores
 * a key (a board whose card is not the focused one) leave the key to the
 * surface that owns it, while two live surfaces never both act on the
 * same keystroke.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  if (event.isComposing) return;

  const typing = isTextField(event.target);

  for (const binding of [...registry.value]) {
    if (
      binding.scope !== GLOBAL_SCOPE &&
      !activeScopes.value.includes(binding.scope)
    ) {
      continue;
    }
    if (typing && !binding.allowInInput) continue;
    if (!matches(event, binding)) continue;
    binding.handler(event);
    if (event.defaultPrevented) return;
  }
}

/** The listener lives only while there is something registered. */
function sync() {
  if (typeof document === "undefined") return;
  const shouldListen = registry.value.length > 0;
  if (shouldListen && !listening) {
    document.addEventListener("keydown", onKeydown);
    listening = true;
  } else if (!shouldListen && listening) {
    document.removeEventListener("keydown", onKeydown);
    listening = false;
  }
}

function register(binding: KeyBinding): number {
  const entry: RegisteredBinding = {
    id: (nextId += 1),
    key: binding.key,
    modifiers: binding.modifiers ?? [],
    scope: binding.scope ?? GLOBAL_SCOPE,
    description: binding.description,
    allowInInput: binding.allowInInput ?? false,
    handler: binding.handler,
  };
  registry.value = [...registry.value, entry];
  sync();
  return entry.id;
}

function unregister(ids: readonly number[]) {
  if (ids.length === 0) return;
  registry.value = registry.value.filter((binding) => !ids.includes(binding.id));
  sync();
}

/**
 * Registers the shortcuts of the calling component for its lifetime.
 *
 * `bindings` and `scope` may be reactive: a surface that only shows its
 * shortcuts while it is open (a drawer, the sheet of `?`) registers them
 * with a getter and activates its scope with another one.
 *
 * Returns the disposer, for a caller that is not a component scope; the
 * composable also disposes itself when the component unmounts.
 */
export function useKeymap(
  bindings: MaybeRefOrGetter<readonly KeyBinding[]>,
  options: {
    scope?: MaybeRefOrGetter<string | null | undefined>;
  } = {},
): () => void {
  let ownedIds: number[] = [];
  let ownedScope: string | null = null;

  function applyBindings(list: readonly KeyBinding[]) {
    unregister(ownedIds);
    ownedIds = list.map(register);
  }

  function applyScope(scope: string | null | undefined) {
    if (ownedScope !== null) {
      activeScopes.value = activeScopes.value.filter(
        (name) => name !== ownedScope,
      );
    }
    ownedScope = scope && scope !== GLOBAL_SCOPE ? scope : null;
    if (ownedScope !== null) {
      activeScopes.value = [...activeScopes.value, ownedScope];
    }
  }

  const stopBindings = watch(
    () => toValue(bindings),
    (list) => applyBindings(list),
    { immediate: true },
  );
  const stopScope = watch(
    () => toValue(options.scope ?? null),
    (scope) => applyScope(scope),
    { immediate: true },
  );

  function dispose() {
    stopBindings();
    stopScope();
    unregister(ownedIds);
    ownedIds = [];
    applyScope(null);
  }

  if (getCurrentScope()) onScopeDispose(dispose);

  return dispose;
}

/** The registry, as the sheet of `?` reads it. */
export function useKeymapRegistry() {
  const bindings = computed(() => registry.value);
  const groups = computed(() => {
    const scopes = [
      GLOBAL_SCOPE,
      ...new Set(
        registry.value
          .map((binding) => binding.scope)
          .filter((scope) => scope !== GLOBAL_SCOPE),
      ),
    ];
    return scopes
      .map((scope) => ({
        scope,
        bindings: registry.value.filter((binding) => binding.scope === scope),
      }))
      .filter((group) => group.bindings.length > 0);
  });
  const scopes = computed(() => activeScopes.value);
  return { bindings, groups, scopes };
}

/**
 * Whether a scoped surface already answers this key right now.
 *
 * The palette opens with `/` only where that key is free: /tasks binds `/`
 * to its search box, and two owners of one key would make the keystroke
 * depend on the order of registration. Reading the registry keeps the
 * palette from carrying its own list of the screens that bind `/`.
 *
 * The bindings of the global scope are left out on purpose: a global
 * binding is the layer itself, and the surface that asks is one of them.
 */
export function useKeymapScopedOwner(key: string) {
  const { bindings, scopes } = useKeymapRegistry();
  return computed(() =>
    bindings.value.some(
      (binding) =>
        binding.scope !== GLOBAL_SCOPE &&
        binding.key.toLowerCase() === key.toLowerCase() &&
        scopes.value.includes(binding.scope),
    ),
  );
}

/** The keys of a binding, written the way a user reads them. */
export function keyLabels(binding: {
  key: string;
  modifiers?: readonly KeyModifier[];
}): string[] {
  const key =
    KEY_LABELS[binding.key] ??
    (binding.key.length === 1 ? binding.key.toUpperCase() : binding.key);
  return [
    ...(binding.modifiers ?? []).map((modifier) => MODIFIER_LABELS[modifier]),
    key,
  ];
}
