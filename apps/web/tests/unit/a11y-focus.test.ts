import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import BaseView from "~/ui/organisms/base-view.vue";
import ClientDrawer from "~/ui/organisms/client-drawer.vue";

/**
 * The focus indicator of the text inputs (F43, T5, S8).
 *
 * A keyboard user has to see where the caret is. The pattern of the repo is
 * the one of `login-verification.vue`:
 * `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`.
 *
 * `outline-none` is NOT part of it. In Tailwind v4 it writes
 * `--tw-outline-style: none`, and `focus-visible:outline-2` only reads that
 * custom property (`outline-style: var(--tw-outline-style)`), so the pair
 * paints nothing: the ring of the two inputs of `config.vue` that carried
 * both was invisible. The contract asserted here is the visible one: the
 * three classes of the pattern, and no utility that turns the outline off.
 */

const FOCUS_OUTLINE = [
  "focus-visible:outline-2",
  "focus-visible:outline-offset-2",
  "focus-visible:outline-focus",
] as const;

/** The surfaces of this task, relative to `apps/web`. */
const OWNED_SOURCES = [
  "app/ui/organisms/base-view.vue",
  "app/ui/molecules/timer-bar.vue",
  "app/ui/organisms/client-drawer.vue",
  "app/ui/organisms/edit-drawer.vue",
  "app/ui/organisms/config-drawers/config-category-drawer.vue",
  "app/ui/organisms/config-drawers/config-currency-drawer.vue",
  "app/ui/organisms/config-drawers/config-state-drawer.vue",
  "app/ui/organisms/config-drawers/config-type-drawer.vue",
  "app/ui/views/config.vue",
  "app/ui/views/time.vue",
  "app/shared/vendor/richtext/RichTextEditor.vue",
];

const MESSAGES: Record<string, string> = {
  "baseview.switcher": "Cambiar vista",
  "baseview.grid": "Grilla",
  "baseview.list": "Lista",
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "clients.drawer.name": "Nombre o empresa",
  "clients.drawer.email": "Email",
  "clients.drawer.phone": "Teléfono",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

/**
 * The chunks of a source that mention an outline utility: every class
 * attribute and every class string of the script is a single line here, so
 * splitting on quotes and newlines leaves the whole class list in one chunk.
 */
function outlineChunks(source: string): string[] {
  return source.match(/[^"'\n]*outline[^"'\n]*/g) ?? [];
}

describe("the focus outline of the text inputs (F43)", () => {
  afterEach(cleanup);

  it("the shared search input of the list screens shows the focus outline", () => {
    render(BaseView, {
      props: { id: "focus-test", searchPlaceholder: "Buscar…" },
    });

    const search = screen.getByPlaceholderText("Buscar…");
    for (const token of FOCUS_OUTLINE) {
      expect(search.className, token).toContain(token);
    }
    expect(search.className).not.toContain("outline-none");
  });

  it("the inputs of the client drawer show the focus outline", () => {
    render(ClientDrawer, { props: { open: true, initial: null } });

    for (const label of ["Nombre o empresa", "Email", "Teléfono"]) {
      const input = screen.getByLabelText(label);
      for (const token of FOCUS_OUTLINE) {
        expect(input.className, `${label}: ${token}`).toContain(token);
      }
      expect(input.className, label).not.toContain("outline-none");
    }
  });

  for (const file of OWNED_SOURCES) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");

    it(`${file} never switches the outline off`, () => {
      expect(source).not.toMatch(/outline-none/);
    });

    it(`${file} paints the outline with the pattern of the repo`, () => {
      const chunks = outlineChunks(source);
      expect(chunks.length).toBeGreaterThan(0);

      for (const chunk of chunks) {
        for (const token of FOCUS_OUTLINE) {
          expect(chunk, `${file}: ${chunk.trim()}`).toContain(token);
        }
      }
    });
  }
});
