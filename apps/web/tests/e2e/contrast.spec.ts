import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * S16 — el contraste WCAG 2.2 AA de las 7 paletas × 2 temas (DESIGN.md §2.4).
 *
 * S6 — además, `rule` (la línea de 1 px, la única frontera de los inputs,
 * las tarjetas y las celdas del OTP) se afirma a 3:1 contra cada superficie
 * en la que se dibuja (WCAG 1.4.11, spike `odd/tasks/prd-v5-primevue-spike.md`).
 *
 * El contraste se **mide**, no se estima: los tokens se resuelven en el
 * navegador (jsdom no computa `color-mix()` ni la sintaxis de color relativo,
 * así que el valor del CSS no es el valor que se ve) y cada par se convierte
 * a sRGB con un canvas de 1×1 antes de comparar luminancias.
 *
 * La página que se mide lleva **sólo** `tokens.css`: nada del tema de
 * PrimeVue, nada del fondo de la app. Lo que se mide es la hoja de estilos,
 * tal como está en el disco.
 */

/** Un archivo del paquete `apps/web`, desde cualquiera de los dos roots. */
function appFile(...segments: string[]): string {
  const roots = [
    resolve(process.cwd(), "app"),
    resolve(process.cwd(), "apps/web/app"),
  ];
  for (const root of roots) {
    const path = resolve(root, ...segments);
    if (existsSync(path)) return path;
  }
  throw new Error(
    `No se encontró ${segments.join("/")} (probados: ${roots.join(", ")}). ` +
      "El test se corre desde apps/web.",
  );
}

/** La hoja de estilos, tal como está en el disco (L17). */
function readTokensCss(): string {
  return readFileSync(appFile("assets/css/tokens.css"), "utf8");
}

const CSS = readTokensCss();

const PALETTES = ["neutro", "nord", "catppuccin", "gruvbox", "solarized", "tokyo", "one"];
const THEMES = ["light", "dark"];

/** Un par: [token] o [token, alfa, token, alfa, …]. */
type Spec = (string | number)[];

const TEXT = 4.5;
const NONTEXT = 3;

interface Pair {
  label: string;
  foreground: Spec;
  background: Spec;
  threshold: number;
  /** `false` = aviso: se informa, pero no rompe el test (ver más abajo). */
  blocking: boolean;
}

/**
 * Los pares que DESIGN.md §2.4 exige.
 *
 * `error-foreground` es el label del botón de error sólido: en el tema
 * claro es blanco y en el oscuro es casi negro, porque el rojo de error del
 * tema oscuro es claro y el blanco sobre él no llegaba a 4.5:1.
 */
const PAIRS: Pair[] = [];

/** Texto de cuerpo y secundario sobre cada superficie (DESIGN.md §2.4). */
for (const foreground of ["text-primary", "text-secondary"]) {
  for (const background of [
    "background",
    "sidebar",
    "zone",
    "surface",
    "fill",
    "hover",
    "selected",
  ]) {
    PAIRS.push({
      label: `${foreground} on ${background}`,
      foreground: [foreground],
      background: [background],
      threshold: TEXT,
      blocking: true,
    });
  }
}

/** El label sobre el relleno del primario. */
PAIRS.push({
  label: "primary-foreground on primary",
  foreground: ["primary-foreground"],
  background: ["primary"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "primary-foreground on primary-hover",
  foreground: ["primary-foreground"],
  background: ["primary-hover"],
  threshold: TEXT,
  blocking: true,
});

/** El verde como texto (item activo del nav, links, éxito). */
for (const background of ["background", "surface", "selected", "zone", "sidebar", "fill"]) {
  PAIRS.push({
    label: `primary-text on ${background}`,
    foreground: ["primary-text"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}

/** El error como texto, sobre la página y sobre su propio chip. */
for (const background of ["background", "surface", "zone", "fill"]) {
  PAIRS.push({
    label: `error on ${background}`,
    foreground: ["error"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}
PAIRS.push({
  label: "error on error-fill chip over background",
  foreground: ["error"],
  background: ["error-fill", 1, "background"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "error on error-fill chip over surface",
  foreground: ["error"],
  background: ["error-fill", 1, "surface"],
  threshold: TEXT,
  blocking: true,
});

/** El label del botón de error sólido (client-drawer.vue). */
PAIRS.push({
  label: "error-foreground on error",
  foreground: ["error-foreground"],
  background: ["error"],
  threshold: TEXT,
  blocking: true,
});

/** El aviso como texto, sobre la página y sobre su propio chip. */
for (const background of ["background", "zone", "surface"]) {
  PAIRS.push({
    label: `warning on ${background}`,
    foreground: ["warning"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}
PAIRS.push({
  label: "warning on warning chip over surface",
  foreground: ["warning"],
  background: ["warning", 0.1, "surface"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "warning on warning chip over zone",
  foreground: ["warning"],
  background: ["warning", 0.1, "zone"],
  threshold: TEXT,
  blocking: true,
});

/** Elementos no textuales: el anillo de foco (DESIGN.md §2.4). */
for (const background of [
  "background",
  "surface",
  "sidebar",
  "selected",
  "zone",
  "fill",
  "hover",
]) {
  PAIRS.push({
    label: `focus on ${background}`,
    foreground: ["focus"],
    background: [background],
    threshold: NONTEXT,
    blocking: true,
  });
}

/**
 * El borde del chip de aviso (transfer-drawer.vue) es su única frontera, así
 * que tiene que reaching 3:1 contra el fondo del chip y contra la superficie
 * que lo rodea.
 */
PAIRS.push({
  label: "warning border on warning chip",
  foreground: ["warning"],
  background: ["warning", 0.1, "surface"],
  threshold: NONTEXT,
  blocking: true,
});
PAIRS.push({
  label: "warning border on surface",
  foreground: ["warning"],
  background: ["surface"],
  threshold: NONTEXT,
  blocking: true,
});

/**
 * `rule` (la línea de 1 px) es la **única** frontera de los controles que
 * la usan: los inputs, las tarjetas y las celdas del OTP. WCAG 1.4.11 pide
 * 3:1 para el borde que sustituye a un contorno perceptible, así que tiene
 * que alcanzar ese contraste contra cada superficie en la que se dibuja
 * (S6 del spike `odd/tasks/prd-v5-primevue-spike.md`).
 *
 * El dueño eligió **subir su alfa** en vez de quitar la línea y dejarla en
 * manos de la superficie y su sombra (L2 del spike): la línea pesa más y el
 * sistema se lee menos sutil, pero la frontera se ve.
 */
for (const background of [
  "background",
  "sidebar",
  "zone",
  "surface",
  "fill",
  "selected",
]) {
  PAIRS.push({
    label: `rule on ${background}`,
    foreground: ["rule"],
    background: [background],
    threshold: NONTEXT,
    blocking: true,
  });
}

/**
 * Aviso, no_rotura: `error-fill` es el **fondo** del chip de error, no una
 * frontera — el borde del chip lo trae `--error`, que sí se mide como texto
 * más arriba. Se mide y se informa, pero no lo rompe el test.
 */
for (const background of ["background", "sidebar", "surface", "selected"]) {
  PAIRS.push({
    label: `error-fill on ${background}`,
    foreground: ["error-fill"],
    background: [background],
    threshold: NONTEXT,
    blocking: false,
  });
}

test("las 7 paletas × 2 temas cumplen el contraste WCAG 2.2 AA", async ({ page }) => {
  await page.setContent(`<style>${CSS}</style><div id="probe"></div>`);

  const { out: measured, missing } = await page.evaluate(
    ({ palettes, themes, names, pairs }) => {
      const probe = document.getElementById("probe") as HTMLElement;
      // Un token que no está declarado cae en el color heredado: el body se
      // pinta con un centinela para poder distinguirlo de un negro real.
      document.body.style.color = "rgb(1, 2, 3)";
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;

      type Rgba = [number, number, number, number];

      /** El color computado, convertido a sRGB por el propio navegador. */
      const toRgba = (css: string): Rgba => {
        ctx.fillStyle = "rgb(255, 0, 255)";
        ctx.fillStyle = css;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
      };

      const lin = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const lum = (p: Rgba) =>
        0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
      const over = (fg: Rgba, bg: Rgba): Rgba => {
        const a = fg[3] / 255;
        return [
          fg[0] * a + bg[0] * (1 - a),
          fg[1] * a + bg[1] * (1 - a),
          fg[2] * a + bg[2] * (1 - a),
          255,
        ];
      };
      const ratio = (fg: Rgba, bg: Rgba) => {
        const a = lum(fg);
        const b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };

      const values: Record<string, Rgba> = {};
      const missing: string[] = [];
      /** `[token, alfa, token, …]`: la cola se compone sobre el fondo. */
      const resolve = (spec: (string | number)[]): Rgba => {
        if (spec.length === 1) return values[spec[0] as string];
        const tint = values[spec[0] as string].slice() as Rgba;
        tint[3] = Math.round(tint[3] * (spec[1] as number));
        return over(tint, resolve(spec.slice(2)));
      };

      const out: {
        palette: string;
        theme: string;
        cells: { pair: string; ratio: number; threshold: number }[];
      }[] = [];

      for (const palette of palettes) {
        for (const theme of themes) {
          document.documentElement.setAttribute("data-palette", palette);
          document.documentElement.classList.toggle("dark", theme === "dark");
          for (const name of names) {
            probe.style.color = `var(--${name})`;
            const rgba = toRgba(getComputedStyle(probe).color);
            if (rgba[0] === 1 && rgba[1] === 2 && rgba[2] === 3) missing.push(name);
            values[name] = rgba;
          }
          out.push({
            palette,
            theme,
            cells: pairs.map(({ label, foreground, background, threshold }) => {
              const b = resolve(background);
              const bgFlat = b[3] === 255 ? b : over(b, [255, 255, 255, 255]);
              const f = resolve(foreground);
              const fgFlat = f[3] === 255 ? f : over(f, bgFlat);
              return {
                pair: label,
                ratio: Math.round(ratio(fgFlat, bgFlat) * 100) / 100,
                threshold,
              };
            }),
          });
        }
      }
      return { out, missing };
    },
    {
      palettes: PALETTES,
      themes: THEMES,
      names: [
        "background",
        "sidebar",
        "zone",
        "surface",
        "fill",
        "hover",
        "selected",
        "text-primary",
        "text-secondary",
        "primary",
        "primary-hover",
        "primary-foreground",
        "primary-text",
        "focus",
        "error",
        "error-fill",
        "error-foreground",
        "warning",
        "rule",
      ],
      pairs: PAIRS.map(({ label, foreground, background, threshold }) => ({
        label,
        foreground,
        background,
        threshold,
      })),
    },
  );

  const failures = measured.flatMap((combo) =>
    combo.cells
      .filter((cell) => cell.ratio < cell.threshold)
      .map((cell) => ({
        ...cell,
        palette: combo.palette,
        theme: combo.theme,
      })),
  );

  const blocking = failures.filter(
    (failure) => PAIRS.find((pair) => pair.label === failure.pair)?.blocking ?? true,
  );
  const advisory = failures.filter(
    (failure) => !(PAIRS.find((pair) => pair.label === failure.pair)?.blocking ?? true),
  );

  // El informe completo: qué se midió, cuánto y contra qué umbral.
  for (const combo of measured) {
    const lines = combo.cells
      .map(
        (cell) =>
          `${cell.pair}: ${cell.ratio.toFixed(2)} (>= ${cell.threshold}) ${
            cell.ratio >= cell.threshold ? "OK" : "FAIL"
          }`,
      )
      .join("\n");
    console.log(`\n=== ${combo.palette} / ${combo.theme} ===\n${lines}`);
  }

  if (advisory.length > 0) {
    console.log(
      `\n=== avisos (fondo del chip de error, no rompe el test) ===\n${advisory
        .map(
          (failure) =>
            `${failure.palette}/${failure.theme}: ${failure.pair} = ${failure.ratio.toFixed(
              2,
            )} < ${failure.threshold}`,
        )
        .join("\n")}`,
    );
  }

  expect(
    blocking,
    blocking
      .map(
        (failure) =>
          `${failure.palette}/${failure.theme}: ${failure.pair} = ${failure.ratio.toFixed(
            2,
          )} < ${failure.threshold}`,
      )
      .join("\n"),
  ).toEqual([]);

  // Un token que no existe no se puede medir: el test lo dice explícito en
  // vez de medir el color heredado por accidente.
  expect(
    [...new Set(missing)].sort(),
    "tokens.css no declara los tokens que este test mide",
  ).toEqual([]);
});

/**
 * Los dos componentes que pintan con estos tokens no pueden volver a un
 * color fijo.
 *
 * El botón de error sólido necesita un label que dependa del tema (blanco en
 * el claro, casi negro en el oscuro: el rojo de error del tema oscuro es
 * claro) y el borde del chip de aviso es su única frontera, así que no puede
 * ser un tinte al 40 %.
 */
test("los componentes que pintan con estos tokens usan los tokens", () => {
  const clientDrawer = readFileSync(
    appFile("ui/organisms/client-drawer.vue"),
    "utf8",
  );
  expect(clientDrawer).toContain("bg-error");
  expect(clientDrawer).toContain("text-error-foreground");
  expect(clientDrawer).not.toContain("text-white");

  const transferDrawer = readFileSync(
    appFile("ui/organisms/finance-drawers/transfer-drawer.vue"),
    "utf8",
  );
  expect(transferDrawer).toContain("border-warning");
  expect(transferDrawer).not.toContain("border-warning/40");
});
