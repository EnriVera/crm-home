import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";

/**
 * The gate of the i18n keys.
 *
 * A `t("key.that.does.not.exist")` does not break the app: vue-i18n
 * returns the raw key and the user reads "schedules.loadError" on screen
 * (that is how the untranslated errors and the legal links of the footer
 * of the login got in). This test walks the code and fails when a literal
 * key does not exist in the messages.
 */
vi.stubGlobal(
  "defineI18nConfig",
  (factory: () => unknown) => factory(),
);

// The import is dynamic on purpose: `i18n.config.ts` calls the auto-import
// of Nuxt `defineI18nConfig` when it is evaluated, so the stub of the
// global has to be in place BEFORE the module runs. A static import would
// be hoisted above the stub and the module would fail with
// ReferenceError.
const config = (await import("../../i18n/i18n.config")).default as {
  messages: { es: Record<string, unknown> };
};

const APP_DIR = join(import.meta.dirname, "../../app");

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
    } else if (full.endsWith(".vue") || full.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

function resolve(messages: Record<string, unknown>, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      messages,
    );
}

const LITERAL_KEY = /\bt\(\s*['"]([A-Za-z0-9_.]+)['"]/g;

const usedKeys = new Map<string, string>();
for (const file of walk(APP_DIR)) {
  const source = readFileSync(file, "utf-8");
  for (const match of source.matchAll(LITERAL_KEY)) {
    const key = match[1];
    if (!key) continue;
    if (!usedKeys.has(key)) usedKeys.set(key, file);
  }
}

describe("claves i18n", () => {
  test("el código usa al menos una clave (el escaneo no está vacío)", () => {
    expect(usedKeys.size).toBeGreaterThan(20);
  });

  test("toda clave literal existe en los mensajes", () => {
    const missing = [...usedKeys.entries()]
      .filter(([key]) => resolve(config.messages.es, key) === undefined)
      .map(([key, file]) => `${key} (${file})`);
    expect(missing).toEqual([]);
  });
});

/**
 * The reading line of a settings tab (R-09).
 *
 * The label of the tab is the eyebrow of the page and the panel that opens
 * carries its own title: the two say different things, and so do the two
 * subtitles. "Perfil" opens with "Información personal"; the appearance
 * tab opens with a title of its own.
 */
describe("la línea de lectura de las pestañas de ajustes", () => {
  const messages = config.messages.es as Record<string, Record<string, string>>;

  test("la pestaña y su panel no dicen lo mismo", () => {
    expect(messages.config!.tabs!.apariencia).not.toBe(
      messages.config!.appearance!.title,
    );
    expect(messages.config!.tabs!.perfil).not.toBe(
      messages.config!.profile!.title,
    );
  });

  test("los dos subtítulos de la pestaña de apariencia dicen cosas distintas", () => {
    expect(messages.config!.tabs!.aparienciaSubtitle).not.toBe(
      messages.config!.appearance!.subtitle,
    );
  });
});

/**
 * One vocabulary in Spanish (T17, S1).
 *
 * The app speaks one language and names each object with one word: the
 * overview is called "Panel" (not the English "Dashboard") and the object
 * that tracks time is called "Timer" in the navigation, on the dashboard
 * card and in the history, never "Temporizador".
 */
describe("el vocabulario del producto", () => {
  const messages = config.messages.es;

  function strings(
    node: unknown,
    path: string[] = [],
  ): [string, string][] {
    if (typeof node === "string") return [[path.join("."), node]];
    if (node && typeof node === "object") {
      return Object.entries(node as Record<string, unknown>).flatMap(
        ([key, value]) => strings(value, [...path, key]),
      );
    }
    return [];
  }

  const entries = strings(messages);

  test("ningún texto en español dice Dashboard", () => {
    const offenders = entries.filter(([, value]) => /dashboard/i.test(value));
    expect(offenders).toEqual([]);
  });

  test("las claves que nombran el timer usan la misma palabra", () => {
    const timerKeys = [
      "nav.time",
      "time.title",
      "config.modules.time",
      "dashboard.timerTitle",
      "time.freeTimer",
    ];
    for (const key of timerKeys) {
      expect(resolve(messages, key), key).toMatch(/timer/i);
    }
    const translated = entries.filter(([, value]) => /temporizador/i.test(value));
    expect(translated).toEqual([]);
  });
});
