/// <reference types="vitest" />
import { mount } from "@vue/test-utils";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as icons from "~/shared/vendor/icons";
import {
  ICON_MAP,
  KEYLINE_COLLECTION,
  KEYLINE_ICON_NAMES,
} from "~/shared/vendor/icons/keyline-icons";

const require = createRequire(import.meta.url);

/**
 * The icons of the app are Keyline Icons, vendored locally and registered
 * with addCollection (PRD-v5 S11, DESIGN.md:219-225). The barrel keeps the
 * export names of the Phosphor barrel, so no consumer file changes: this test
 * pins that contract and the drawing behind every name.
 */
const EXPECTED_EXPORTS = [
  "PhArrowCounterClockwise",
  "PhArrowsLeftRight",
  "PhBank",
  "PhCashRegister",
  "PhCheck",
  "PhCheckSquare",
  "PhClock",
  "PhCoins",
  "PhDotsThree",
  "PhEnvelope",
  "PhGear",
  "PhInfo",
  "PhKanban",
  "PhLinkSimple",
  "PhList",
  "PhListBullets",
  "PhMagnifyingGlass",
  "PhMonitor",
  "PhMoon",
  "PhPencilSimple",
  "PhPlay",
  "PhPlus",
  "PhShieldCheck",
  "PhSignOut",
  "PhSlidersHorizontal",
  "PhSquare",
  "PhSquaresFour",
  "PhSun",
  "PhTextB",
  "PhTextItalic",
  "PhTimer",
  "PhTrash",
  "PhTrendDown",
  "PhTrendUp",
  "PhUser",
  "PhUsers",
  "PhWallet",
  "PhX",
];

/** The Keyline icon behind every export name. */
const EXPECTED_KEYLINE: Record<string, string> = {
  PhArrowCounterClockwise: "refresh-ccw",
  PhArrowsLeftRight: "arrow-left-right",
  PhBank: "landmark",
  PhCashRegister: "calculator",
  PhCheck: "check",
  PhCheckSquare: "square-check",
  PhClock: "clock",
  PhCoins: "coins",
  PhDotsThree: "more-vertical",
  PhEnvelope: "mail",
  PhGear: "settings",
  PhInfo: "info",
  PhKanban: "columns-3",
  PhLinkSimple: "link",
  PhList: "list",
  PhListBullets: "list-bullet-indent",
  PhMagnifyingGlass: "search",
  PhMonitor: "monitor",
  PhMoon: "moon",
  PhPencilSimple: "pen",
  PhPlay: "play",
  PhPlus: "plus",
  PhShieldCheck: "shield-check",
  PhSignOut: "log-out",
  PhSlidersHorizontal: "sliders-horizontal",
  PhSquare: "square",
  PhSquaresFour: "grid-2x2",
  PhSun: "sun",
  PhTextB: "bold",
  PhTextItalic: "italic",
  PhTimer: "timer",
  PhTrash: "bin",
  PhTrendDown: "trending-down",
  PhTrendUp: "trending-up",
  PhUser: "user",
  PhUsers: "users",
  PhWallet: "wallet",
  PhX: "x",
};

/** The `d` of every path of an SVG body, in order. */
function pathData(body: string): string[] {
  return [...body.matchAll(/\sd="([^"]+)"/g)].map((match) => match[1] as string);
}

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

describe("vendor de iconos: Keyline local", () => {
  it("mantiene los nombres de exportación del barrel de Phosphor", () => {
    const exported = Object.keys(icons).filter((name) => name.startsWith("Ph"));

    expect(exported.sort()).toEqual([...EXPECTED_EXPORTS].sort());
  });

  it("mantiene cada nombre de exportación como componente", () => {
    for (const name of EXPECTED_EXPORTS) {
      const component = (icons as Record<string, unknown>)[name];

      expect(component, name).toBeDefined();
      expect(typeof component, name).toBe("object");
      expect(component, name).toHaveProperty("setup");
    }
  });

  it("dibuja el cuerpo SVG local de Keyline de cada icono", () => {
    for (const [exportName, keylineName] of Object.entries(EXPECTED_KEYLINE)) {
      const component = (icons as Record<string, unknown>)[exportName] as never;
      const wrapper = mount(component, { props: { size: 16 } });
      const svg = wrapper.find("svg");

      expect(svg.exists(), exportName).toBe(true);
      expect(svg.attributes("viewBox"), exportName).toBe("0 0 24 24");
      expect(svg.attributes("width"), exportName).toBe("16");
      expect(svg.attributes("height"), exportName).toBe("16");

      const body = KEYLINE_COLLECTION.icons[keylineName as "check"]?.body ?? "";
      const drawn = svg.findAll("path").map((path) => path.attributes("d"));
      expect(drawn, exportName).toEqual(pathData(body));
    }
  });

  it("no llama a la API de Iconify al dibujar los iconos", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const openSpy = vi.spyOn(XMLHttpRequest.prototype, "open");

    for (const name of EXPECTED_EXPORTS) {
      const component = (icons as Record<string, unknown>)[name] as never;
      mount(component, { props: { size: 16 } });
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("vendoriza los cuerpos de @iconify-json/keyline-icons sin dibujarlos a mano", () => {
    const source = require("@iconify-json/keyline-icons/icons.json") as {
      icons: Record<string, { body: string }>;
    };

    for (const [exportName, keylineName] of Object.entries(EXPECTED_KEYLINE)) {
      const original = source.icons[keylineName];

      expect(original, exportName).toBeDefined();
      expect(KEYLINE_COLLECTION.icons[keylineName as "check"]?.body, exportName).toBe(
        original?.body,
      );
    }
  });

  it("vendoriza solo la unión cerrada de iconos que usa la app", () => {
    const vendored = Object.keys(KEYLINE_COLLECTION.icons).sort();
    const used = [...new Set(Object.values(EXPECTED_KEYLINE))].sort();

    expect(vendored).toEqual(used);
    expect([...KEYLINE_ICON_NAMES].sort()).toEqual(used);
  });

  it("mapea cada nombre de exportación con el icono de Keyline de la tabla", () => {
    expect(ICON_MAP).toEqual(EXPECTED_KEYLINE);
  });

  it("mantiene el contrato de props de los iconos de Phosphor", () => {
    const wrapper = mount(icons.PhCheck as never, {
      props: { size: 14, weight: "bold" },
      attrs: { class: "text-primary-600", "aria-hidden": "true" },
    });
    const svg = wrapper.find("svg");

    expect(svg.attributes("width")).toBe("14");
    expect(svg.attributes("height")).toBe("14");
    expect(svg.classes()).toContain("text-primary-600");
    expect(svg.attributes("aria-hidden")).toBe("true");
  });

  it("deja el tamaño en 1em cuando el consumidor no pasa size", () => {
    const wrapper = mount(icons.PhCheck as never);
    const svg = wrapper.find("svg");

    expect(svg.attributes("width")).toBe("1em");
    expect(svg.attributes("height")).toBe("1em");
  });

  it("deja la app sin importaciones de @phosphor-icons/vue", () => {
    const appDirectory = join(process.cwd(), "app");
    const sources = walk(appDirectory).filter((file) => /\.(ts|vue)$/.test(file));

    expect(sources.length).toBeGreaterThan(0);

    for (const file of sources) {
      expect(readFileSync(file, "utf8"), file).not.toContain("@phosphor-icons/vue");
    }
  });
});
