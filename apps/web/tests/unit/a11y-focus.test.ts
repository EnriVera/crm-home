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

/**
 * The rule of the ring: every control the keyboard can reach carries the
 * pattern of the repo. It is a function so the guard can be asked about a
 * control that does not live in a file of its own.
 */
function ringRule(file: string, controls: Control[]): void {
  expect(controls.length).toBeGreaterThan(0);

  for (const { tag, attributes } of controls) {
    for (const token of FOCUS_OUTLINE) {
      expect(attributes, `${file}: <${tag}> ${token}`).toContain(token);
    }
  }
}

/**
 * The four finance drawers. They hold the whole finance form, and they were
 * the ones left out of the rule below: the hero amount input of three of them
 * carried `outline-none`, and a control with no outline utility at all is
 * invisible to the chunk check, so they get an assertion of their own.
 */
const FINANCE_DRAWERS = [
  "app/ui/organisms/finance-drawers/account-drawer.vue",
  "app/ui/organisms/finance-drawers/expense-drawer.vue",
  "app/ui/organisms/finance-drawers/income-drawer.vue",
  "app/ui/organisms/finance-drawers/transfer-drawer.vue",
];

/** The surfaces of this task, relative to `apps/web`. */
const OWNED_SOURCES = [
  // The ring of the shared field and switcher lives in the molecules since
  // the row vocabulary landed; base-view.vue only composes them, so it has no
  // focusable control of its own to own.
  "app/ui/molecules/search-input.vue",
  "app/ui/molecules/view-switcher.vue",
  "app/ui/molecules/button.vue",
  "app/ui/molecules/timer-bar.vue",
  "app/ui/organisms/client-drawer.vue",
  "app/ui/organisms/edit-drawer.vue",
  "app/ui/organisms/config-drawers/config-category-drawer.vue",
  "app/ui/organisms/config-drawers/config-currency-drawer.vue",
  "app/ui/organisms/config-drawers/config-state-drawer.vue",
  "app/ui/organisms/config-drawers/config-type-drawer.vue",
  "app/ui/views/config.vue",
  "app/ui/views/tasks.vue",
  "app/ui/views/time.vue",
  "app/shared/vendor/richtext/RichTextEditor.vue",
  ...FINANCE_DRAWERS,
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

/**
 * Every element of the markup, with the attributes it carries. A quoted
 * attribute is matched as a whole, because its value can hold a `>`
 * (`v-if="accounts.length > 0"`).
 */
const ELEMENT = /<([a-z][a-z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

/** The native controls the guard has always read. */
const NATIVE_TAGS = new Set(["input", "select", "textarea", "button"]);

/**
 * The custom controls the keyboard reaches: a `role="button"` on any tag, a
 * `tabindex="0"` on any tag and a link with an `href`. They are not native,
 * so the guard used to walk past them: one added tomorrow would ship without
 * the ring and the guard would stay green.
 */
const ROLE_BUTTON = /(^|\s):?role\s*=\s*["']button["']/;
const TABINDEX_ZERO = /(^|\s):?tabindex\s*=\s*["']0["']/;
const HREF = /(^|\s):?href\s*=/;

/**
 * Whether the element is a control the keyboard can reach. A native one
 * always is; a custom one is when it carries the role or the tab stop that
 * puts it in the tab order.
 */
function isControl(tag: string, attributes: string): boolean {
  if (NATIVE_TAGS.has(tag)) return true;
  if (ROLE_BUTTON.test(attributes) || TABINDEX_ZERO.test(attributes)) return true;

  return tag === "a" && HREF.test(attributes);
}

describe("the focus ring of the finance drawers (F43)", () => {
  for (const file of FINANCE_DRAWERS) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");

    it(`${file} gives every focusable control the focus pattern`, () => {
      ringRule(file, controlsIn(source));
    });
  }
});

/**
 * The template of a source, without the comments it holds.
 *
 * The controls of a component live in its template, and a tag that only a
 * comment mentions is not a control: `button.vue` writes about the
 * `<button>` it replaced, and the guard has to read the markup and not the
 * prose around it.
 */
function templateOf(source: string): string {
  const start = source.indexOf("<template>");
  const end = source.lastIndexOf("</template>");
  const template =
    start === -1 || end === -1 ? source : source.slice(start, end);

  return template.replace(/<!--[\s\S]*?-->/g, "");
}

/**
 * The controls the keyboard cannot reach.
 *
 * A control with the `disabled` attribute is never in the tab order, a
 * hidden input is not a control at all, and a control that is hidden from
 * the assistive tech is a decoration. None of them has to show the ring.
 *
 * A bound `:disabled` is not one of them: the control comes back when the
 * state that disabled it passes, so it still has to carry the ring.
 */
const OUT_OF_REACH =
  /(?:\s|^)disabled(?=[\s=/>])|type\s*=\s*"hidden"|aria-hidden\s*=\s*"true"/;

interface Control {
  tag: string;
  attributes: string;
}

/** Every control of a text, native or custom. */
function controlsIn(text: string): Control[] {
  return [...text.matchAll(ELEMENT)]
    .map(([, tag, attributes]) => ({ tag: tag!, attributes: attributes! }))
    .filter(({ tag, attributes }) => isControl(tag, attributes));
}

/** Every control of the template of a source, native or custom. */
function controlsOf(source: string): Control[] {
  return controlsIn(templateOf(source));
}

/** The controls of a source that the keyboard can reach. */
function reachableControls(source: string): Control[] {
  return controlsOf(source).filter(
    (control) => !OUT_OF_REACH.test(control.attributes),
  );
}

describe("the focus ring of the owned files (F43)", () => {
  for (const file of OWNED_SOURCES) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");

    it(`${file} gives every control the keyboard can reach the focus pattern`, () => {
      ringRule(file, reachableControls(source));
    });
  }
});

describe("the controls the guard reads (F43)", () => {
  const source = [
    "<template>",
    "  <!-- a <button> that only the prose mentions -->",
    '  <button class="rounded">a</button>',
    '  <button disabled class="rounded">b</button>',
    '  <button :disabled="busy" class="rounded">c</button>',
    '  <input type="hidden" />',
    '  <button aria-hidden="true" class="rounded">d</button>',
    "</template>",
  ].join("\n");

  it("reads the markup and not the prose around it", () => {
    expect(controlsOf(source).map((control) => control.tag)).toEqual([
      "button",
      "button",
      "button",
      "input",
      "button",
    ]);
  });

  it("skips the controls the keyboard cannot reach", () => {
    expect(
      reachableControls(source).map((control) => control.attributes),
    ).toEqual([
      ' class="rounded"',
      ' :disabled="busy" class="rounded"',
    ]);
  });
});

/**
 * The custom controls: a `role="button"` on any tag, a `tabindex="0"` on any
 * tag and a link with an `href`. They are not native, so the guard used to
 * walk past them and one added tomorrow would ship without the ring.
 */
describe("the custom controls the guard reads (F43)", () => {
  const source = [
    "<template>",
    '  <div role="button" class="rounded">a</div>',
    '  <span tabindex="0" class="rounded">b</span>',
    '  <a href="/tasks" class="rounded">c</a>',
    '  <a role="button" class="rounded">d</a>',
    '  <a class="rounded">e</a>',
    '  <div role="group" class="rounded">f</div>',
    '  <div tabindex="-1" class="rounded">g</div>',
    "</template>",
  ].join("\n");

  it("reads the custom controls the keyboard can reach", () => {
    expect(controlsOf(source).map((control) => control.tag)).toEqual([
      "div",
      "span",
      "a",
      "a",
    ]);
  });

  it("skips the custom controls the keyboard cannot reach", () => {
    const unreachable = [
      "<template>",
      '  <div role="button" disabled class="rounded">a</div>',
      '  <div role="button" :disabled="busy" class="rounded">b</div>',
      '  <a href="/tasks" aria-hidden="true" class="rounded">c</a>',
      "</template>",
    ].join("\n");

    expect(
      reachableControls(unreachable).map((control) => control.attributes),
    ).toEqual([' role="button" :disabled="busy" class="rounded"']);
  });

  it("asks a custom control for the ring", () => {
    const without = [
      "<template>",
      '  <div role="button" class="rounded">a</div>',
      "</template>",
    ].join("\n");

    expect(() => ringRule("custom.vue", reachableControls(without))).toThrow(
      /focus-visible:outline-2/,
    );
  });
});
