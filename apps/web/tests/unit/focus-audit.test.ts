import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The focus audit of the files the guard of `a11y-focus.test.ts` does not
 * cover (DESIGN.md §12: "fuera de los dieciocho archivos cubiertos quedan
 * vistas sin auditar").
 *
 * The guard holds the eighteen files it names. This one holds the rest of
 * the app: the views, the shell, and the molecules and organisms that
 * carry a control of their own. The contract is the same one the guard
 * holds: every control the keyboard can reach carries the pattern of the
 * repo, and no file switches the outline off.
 *
 * The pattern is
 * `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`:
 * the canonical ring of DESIGN.md §11 is `outline: 2px solid var(--focus)`,
 * and `outline-focus` is the utility that paints it.
 *
 * `outline-none` is NOT part of the pattern. In Tailwind v4 it writes
 * `--tw-outline-style: none`, and `focus-visible:outline-2` only reads
 * that property, so the pair paints nothing.
 */

const FOCUS_OUTLINE = [
  "focus-visible:outline-2",
  "focus-visible:outline-offset-2",
  "focus-visible:outline-focus",
] as const;

/**
 * The files the audit holds that carry a control the keyboard can reach.
 */
const AUDITED_SOURCES = [
  // The shell.
  "app/layouts/auth.vue",
  "app/layouts/legal.vue",
  "app/ui/organisms/app-sidebar.vue",
  "app/ui/organisms/app-topbar.vue",
  // The molecules.
  "app/ui/molecules/color-swatches.vue",
  "app/ui/molecules/command-palette.vue",
  "app/ui/molecules/inline-confirm.vue",
  "app/ui/molecules/palette-swatch.vue",
  "app/ui/molecules/shortcuts-sheet.vue",
  "app/ui/molecules/sidebar-nav-item.vue",
  "app/ui/molecules/task-card.vue",
  "app/ui/molecules/time-rail.vue",
  "app/ui/molecules/timer-coachmark.vue",
  // The organisms.
  "app/ui/organisms/appearance-settings.vue",
  "app/ui/organisms/coming-soon.vue",
  "app/ui/organisms/kanban-board.vue",
  "app/ui/organisms/task-drawer.vue",
  // The views.
  "app/ui/views/clients.vue",
  "app/ui/views/dashboard.vue",
  "app/ui/views/login-verification.vue",
  "app/ui/views/login.vue",
  "app/ui/views/not-found.vue",
];

/**
 * The files the audit holds with no control of their own: they compose the
 * shared ones (`Button`, `SearchInput`, `ViewSwitcher`), which the guard of
 * `a11y-focus.test.ts` owns.
 */
const DELEGATING_SOURCES = [
  "app/layouts/default.vue",
  "app/ui/molecules/account-icon.vue",
  "app/ui/molecules/app-logomark.vue",
  "app/ui/molecules/client-card.vue",
  "app/ui/molecules/config-card.vue",
  "app/ui/molecules/config-delete-action.vue",
  "app/ui/molecules/record-list.vue",
  "app/ui/molecules/record-row.vue",
  "app/ui/organisms/base-view.vue",
  "app/ui/organisms/finance-bars.vue",
  "app/ui/organisms/legal-page.vue",
  "app/ui/organisms/time-donut.vue",
  "app/ui/views/cookies.vue",
  "app/ui/views/expenses.vue",
  "app/ui/views/incomes.vue",
  "app/ui/views/privacy.vue",
  "app/ui/views/terms.vue",
  "app/ui/views/transfers.vue",
];

/**
 * The eighteen files of `a11y-focus.test.ts`, the ones that live inside
 * `app/ui` and `app/layouts`: the guard owns them and this audit does not
 * read them.
 */
const GUARDED_ELSEWHERE = [
  "app/ui/molecules/button.vue",
  "app/ui/molecules/search-input.vue",
  "app/ui/molecules/timer-bar.vue",
  "app/ui/molecules/view-switcher.vue",
  "app/ui/organisms/client-drawer.vue",
  "app/ui/organisms/config-drawers/config-category-drawer.vue",
  "app/ui/organisms/config-drawers/config-currency-drawer.vue",
  "app/ui/organisms/config-drawers/config-state-drawer.vue",
  "app/ui/organisms/config-drawers/config-type-drawer.vue",
  "app/ui/organisms/edit-drawer.vue",
  "app/ui/organisms/finance-drawers/account-drawer.vue",
  "app/ui/organisms/finance-drawers/expense-drawer.vue",
  "app/ui/organisms/finance-drawers/income-drawer.vue",
  "app/ui/organisms/finance-drawers/transfer-drawer.vue",
  "app/ui/views/config.vue",
  "app/ui/views/tasks.vue",
  "app/ui/views/time.vue",
];

/**
 * The template of a source, without the comments it holds.
 *
 * The controls of a component live in its template, and a tag that only a
 * comment mentions is not a control.
 */
function templateOf(source: string): string {
  const start = source.indexOf("<template>");
  const end = source.lastIndexOf("</template>");
  const template =
    start === -1 || end === -1 ? source : source.slice(start, end);

  return template.replace(/<!--[\s\S]*?-->/g, "");
}

/**
 * A tag of a template, with the attributes it carries. A quoted attribute
 * is matched as a whole, because its value can hold a `>`
 * (`v-if="accounts.length > 0"`).
 */
const TAG = /<([a-zA-Z][\w.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

const NATIVE_CONTROLS = new Set(["input", "select", "textarea", "button"]);

/** The router links: they render an anchor with an `href`. */
const ROUTER_LINKS = new Set(["NuxtLink", "RouterLink"]);

/**
 * Whether the keyboard can reach a tag.
 *
 * The native controls and the anchors are in the tab order by themselves.
 * A custom control (`role="button"`, `tabindex="0"`) is in it too, and
 * the router links render an anchor, so they count as one.
 *
 * A custom COMPONENT is not a DOM element: the control it renders is
 * audited in the file that owns it (the ring of the swatch of a palette
 * lives in `palette-swatch.vue`, not in the tag that mounts it).
 */
function isReachable(tag: string, attributes: string): boolean {
  if (NATIVE_CONTROLS.has(tag)) return true;
  if (ROUTER_LINKS.has(tag)) return true;
  if (tag === "a" && /\shref\s*=/.test(attributes)) return true;
  if (tag !== tag.toLowerCase()) return false;
  if (/\srole\s*=\s*"button"/.test(attributes)) return true;
  if (/\stabindex\s*=\s*"-1"/.test(attributes)) return false;
  if (/\stabindex\s*=\s*"0"/.test(attributes)) return true;
  // A bound tabindex is a tab stop the state decides: it comes back.
  if (/(?:^|\s):tabindex\s*=/.test(attributes)) return true;
  return false;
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

/** Every control of the template of a source that the keyboard can reach. */
function reachableControls(source: string): Control[] {
  return [...templateOf(source).matchAll(TAG)]
    .map(([, tag, attributes]) => ({ tag: tag!, attributes: attributes! }))
    .filter(({ tag, attributes }) => isReachable(tag, attributes))
    .filter(({ attributes }) => !OUT_OF_REACH.test(attributes));
}

function sourceOf(file: string): string {
  return readFileSync(resolve(process.cwd(), file), "utf8");
}

describe("the focus ring of the audited files (F43)", () => {
  for (const file of AUDITED_SOURCES) {
    it(`${file} never switches the outline off`, () => {
      expect(sourceOf(file)).not.toMatch(/outline-none/);
    });

    it(`${file} gives every control the keyboard can reach the focus pattern`, () => {
      const controls = reachableControls(sourceOf(file));
      expect(controls.length).toBeGreaterThan(0);

      for (const { tag, attributes } of controls) {
        for (const token of FOCUS_OUTLINE) {
          expect(attributes, `${file}: <${tag}> ${token}`).toContain(token);
        }
      }
    });
  }
});

describe("the audited files with no control of their own (F43)", () => {
  for (const file of DELEGATING_SOURCES) {
    it(`${file} never switches the outline off`, () => {
      expect(sourceOf(file)).not.toMatch(/outline-none/);
    });

    it(`${file} has no control of its own to paint`, () => {
      expect(reachableControls(sourceOf(file))).toEqual([]);
    });
  }
});

/** Every `.vue` file of a directory, recursively. */
function vueFilesOf(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...vueFilesOf(path));
    else if (entry.name.endsWith(".vue")) files.push(path);
  }
  return files;
}

describe("the coverage of the audit (F43)", () => {
  it("every file of app/ui and app/layouts is audited or owned by the guard", () => {
    const covered = new Set([
      ...GUARDED_ELSEWHERE,
      ...AUDITED_SOURCES,
      ...DELEGATING_SOURCES,
    ]);

    const files = [
      ...vueFilesOf(resolve(process.cwd(), "app/ui")),
      ...vueFilesOf(resolve(process.cwd(), "app/layouts")),
    ];
    const uncovered = files
      .map((file) => relative(process.cwd(), file))
      .filter((file) => !covered.has(file));

    expect(uncovered).toEqual([]);
  });
});

describe("the controls the audit reads (F43)", () => {
  const source = [
    "<template>",
    "  <!-- a <button> that only the prose mentions -->",
    '  <button class="rounded">a</button>',
    '  <button disabled class="rounded">b</button>',
    '  <button :disabled="busy" class="rounded">c</button>',
    '  <input type="hidden" />',
    '  <button aria-hidden="true" class="rounded">d</button>',
    '  <div role="button" class="rounded">e</div>',
    '  <div tabindex="0" class="rounded">f</div>',
    '  <div tabindex="-1" class="rounded">g</div>',
    '  <a href="/somewhere">h</a>',
    '  <NuxtLink to="/somewhere">i</NuxtLink>',
    '  <PaletteSwatch :tabindex="0" />',
    "</template>",
  ].join("\n");

  it("reads the markup and not the prose around it", () => {
    expect(reachableControls(source).map((control) => control.tag)).toEqual([
      "button",
      "button",
      "div",
      "div",
      "a",
      "NuxtLink",
    ]);
  });

  it("skips the controls the keyboard cannot reach", () => {
    expect(
      reachableControls(source).map((control) => control.attributes),
    ).toEqual([
      ' class="rounded"',
      ' :disabled="busy" class="rounded"',
      ' role="button" class="rounded"',
      ' tabindex="0" class="rounded"',
      ' href="/somewhere"',
      ' to="/somewhere"',
    ]);
  });
});
