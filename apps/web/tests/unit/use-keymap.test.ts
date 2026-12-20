import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GLOBAL_SCOPE,
  keyLabels,
  useKeymap,
  useKeymapRegistry,
} from "~/composables/use-keymap";

/**
 * The keyboard layer of the app (F3, T7, S2).
 *
 * A user who comes from Linear or GitHub expects a keyboard, and the
 * product had a single shortcut in the whole app. The layer is a
 * registry: a shortcut declares its key, its modifiers, its handler, a
 * human description and the scope it lives in, and the sheet of `?`
 * reads the same registry (two sources of truth would drift the first
 * time somebody adds a shortcut).
 *
 * The three contracts this file pins:
 * - a shortcut never steals a keystroke from a field being typed into,
 *   unless the binding says so;
 * - a shortcut of a scope only fires while that scope is active;
 * - an event the browser already handled is not handled twice.
 */

const scopes: EffectScope[] = [];

/** Registers bindings the way a component does, for one test. */
function mount(
  bindings: Parameters<typeof useKeymap>[0],
  options?: Parameters<typeof useKeymap>[1],
): EffectScope {
  const scope = effectScope();
  scopes.push(scope);
  scope.run(() => {
    useKeymap(bindings, options);
  });
  return scope;
}

function press(
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

/** An input appended to the body, focused, so the event target is a field. */
function focusedInput(): HTMLInputElement {
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  return input;
}

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  document.body.innerHTML = "";
});

describe("useKeymap", () => {
  it("dispara el atajo cuando no hay un campo de texto con foco", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);

    press("n", {}, document.body);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("no dispara el atajo mientras un campo de texto tiene foco", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);
    const input = focusedInput();

    press("n", {}, input);

    expect(handler).not.toHaveBeenCalled();
  });

  it("tampoco dispara dentro de un textarea ni de un select", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);

    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    document.body.append(textarea, select);

    press("n", {}, textarea);
    press("n", {}, select);

    expect(handler).not.toHaveBeenCalled();
  });

  it("dispara dentro de un campo cuando el atajo lo pide", () => {
    const handler = vi.fn();
    mount([
      { key: "k", modifiers: ["meta"], description: "Paleta", handler, allowInInput: true },
    ]);
    const input = focusedInput();

    press("k", { metaKey: true }, input);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("no dispara un atajo de otro scope", () => {
    const drawer = vi.fn();
    mount([{ key: "Escape", scope: "drawer", description: "Cerrar", handler: drawer }]);
    mount([], { scope: "board" });

    press("Escape", {}, document.body);

    expect(drawer).not.toHaveBeenCalled();
  });

  it("dispara el atajo de un scope cuando ese scope está activo", () => {
    const drawer = vi.fn();
    mount([{ key: "Escape", scope: "drawer", description: "Cerrar", handler: drawer }]);
    mount([], { scope: "drawer" });

    press("Escape", {}, document.body);

    expect(drawer).toHaveBeenCalledTimes(1);
  });

  it("un atajo global dispara aunque haya otro scope activo", () => {
    const handler = vi.fn();
    mount([{ key: "?", scope: GLOBAL_SCOPE, description: "Atajos", handler }]);
    mount([], { scope: "drawer" });

    press("?", { shiftKey: true }, document.body);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("deja de disparar cuando el scope se desactiva", () => {
    const drawer = vi.fn();
    const scope = mount([
      { key: "Escape", scope: "drawer", description: "Cerrar", handler: drawer },
    ]);
    const active = mount([], { scope: "drawer" });

    active.stop();
    press("Escape", {}, document.body);

    expect(drawer).not.toHaveBeenCalled();
    expect(scope).toBeDefined();
  });

  it("ignora un evento que el navegador ya manejó", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);

    const event = new KeyboardEvent("keydown", {
      key: "n",
      bubbles: true,
      cancelable: true,
    });
    event.preventDefault();
    document.body.dispatchEvent(event);

    expect(handler).not.toHaveBeenCalled();
  });

  it("exige los modificadores que el atajo declara", () => {
    const handler = vi.fn();
    mount([{ key: "k", modifiers: ["meta"], description: "Paleta", handler }]);

    press("k", {}, document.body);
    expect(handler).not.toHaveBeenCalled();

    press("k", { metaKey: true }, document.body);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("no dispara cuando hay un modificador que el atajo no declara", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);

    press("n", { metaKey: true }, document.body);
    press("n", { ctrlKey: true }, document.body);
    press("n", { altKey: true }, document.body);

    expect(handler).not.toHaveBeenCalled();
  });

  it("acepta shift en un atajo cuyo carácter ya lo necesita", () => {
    const handler = vi.fn();
    mount([{ key: "?", description: "Atajos", handler }]);

    press("?", { shiftKey: true }, document.body);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("no dispara un atajo de una tecla mientras se escribe una mayúscula", () => {
    const handler = vi.fn();
    mount([{ key: "n", description: "Nueva tarea", handler }]);

    press("N", { shiftKey: true }, document.body);

    expect(handler).not.toHaveBeenCalled();
  });
});

describe("el registro de atajos", () => {
  it("expone lo que se registró, con su descripción y su scope", () => {
    mount([
      { key: "n", scope: "tasks", description: "Nueva tarea", handler: vi.fn() },
    ]);

    const { bindings } = useKeymapRegistry();

    expect(bindings.value).toHaveLength(1);
    expect(bindings.value[0]).toMatchObject({
      key: "n",
      scope: "tasks",
      description: "Nueva tarea",
    });
  });

  it("agrupa por scope y deja el global primero", () => {
    mount([
      { key: "Escape", scope: "drawer", description: "Cerrar", handler: vi.fn() },
      { key: "?", description: "Atajos", handler: vi.fn() },
    ]);

    const { groups } = useKeymapRegistry();

    expect(groups.value.map((group) => group.scope)).toEqual([
      GLOBAL_SCOPE,
      "drawer",
    ]);
  });

  it("borra el atajo cuando el componente se desmonta", () => {
    const scope = mount([
      { key: "n", description: "Nueva tarea", handler: vi.fn() },
    ]);

    scope.stop();

    expect(useKeymapRegistry().bindings.value).toHaveLength(0);
  });

  it("sigue a una lista reactiva de atajos", async () => {
    const open = ref(false);
    const scope = effectScope();
    scopes.push(scope);
    scope.run(() => {
      useKeymap(() =>
        open.value
          ? [{ key: "Escape", scope: "sheet", description: "Cerrar", handler: vi.fn() }]
          : [],
      );
    });

    expect(useKeymapRegistry().bindings.value).toHaveLength(0);

    open.value = true;
    await nextTick();

    expect(useKeymapRegistry().bindings.value).toHaveLength(1);
  });

  it("escribe las teclas del atajo para la hoja", () => {
    expect(keyLabels({ key: "ArrowUp", modifiers: [] })).toEqual(["↑"]);
    expect(keyLabels({ key: "k", modifiers: ["meta"] })).toEqual(["⌘", "K"]);
    expect(keyLabels({ key: "Escape", modifiers: [] })).toEqual(["Esc"]);
  });
});
