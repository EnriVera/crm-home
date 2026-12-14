import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/**
 * The touch targets of the login and of the shell (R-03, DESIGN.md §4).
 *
 * The control is drawn at the density of §4 (32 px) and its hit area has to
 * reach the 44 px that the same section asks for on the small screens. The
 * hit area is **measured**: the probe asks the browser which element
 * receives the pointer at a given point, so what is measured is the area
 * that really answers the tap and not the box that is drawn.
 */

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Where the screenshots of this run are written. */
const SHOTS = join(tmpdir(), "crm-antislop-shots");

interface Area {
  /** The box that is drawn. */
  drawn: { width: number; height: number };
  /** The area that receives the pointer. */
  hit: { width: number; height: number };
}

/**
 * The area that receives the pointer around an element.
 *
 * The scan walks the axis in quarter-pixel steps and asks
 * `document.elementFromPoint` who is there: the pseudo element of a
 * control answers as the control itself, so the extension of the hit area
 * is measured and not inferred.
 *
 * A tap that lands on the wrapper of the control counts as a tap on the
 * control: the wrapper is the one that carries the band of the touch
 * target.
 */
async function hitArea(page: Page, selector: string): Promise<Area> {
  return page.evaluate((sel) => {
    const element = document.querySelector(sel);
    if (!element) throw new Error(`No element matches ${sel}`);
    const rect = element.getBoundingClientRect();

    const label = element.closest("label");
    // The band of the touch target of the input lives on its wrapper, so a
    // tap on that wrapper is a tap on the control. The wrapper is the one
    // that carries the band, and only that one.
    const parent = element.parentElement;
    const parentCarriesBand =
      parent !== null &&
      ["::before", "::after"].some((pseudo) => {
        const style = getComputedStyle(parent, pseudo);
        return style.content !== "none" && style.position === "absolute";
      });

    const receives = (x: number, y: number) => {
      const target = document.elementFromPoint(x, y);
      if (!target) return false;
      if (target === element || element.contains(target)) return true;
      return parentCarriesBand && target === parent;
    };

    const scan = (
      from: number,
      to: number,
      point: (value: number) => [number, number],
    ) => {
      let min = Number.NaN;
      let max = Number.NaN;
      for (let value = from; value <= to; value += 0.25) {
        const [x, y] = point(value);
        if (!receives(x, y)) continue;
        if (Number.isNaN(min)) min = value;
        max = value;
      }
      return { min, max };
    };

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const vertical = scan(rect.top - 40, rect.bottom + 40, (v) => [centerX, v]);
    const horizontal = scan(rect.left - 40, rect.right + 40, (v) => [v, centerY]);

    return {
      drawn: { width: rect.width, height: rect.height },
      hit: {
        width: horizontal.max - horizontal.min + 0.25,
        height: vertical.max - vertical.min + 0.25,
      },
    };
  }, selector);
}

function report(name: string, area: Area): void {
  console.log(
    `${name}: drawn ${area.drawn.width.toFixed(0)}x${area.drawn.height.toFixed(0)} px, ` +
      `hit ${area.hit.width.toFixed(0)}x${area.hit.height.toFixed(0)} px`,
  );
}

test.describe("los objetivos táctiles", () => {
  test.beforeAll(() => {
    mkdirSync(SHOTS, { recursive: true });
  });

  test("el login: el CTA y el input llegan a 44 px en la pantalla chica", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/login");
    await page.waitForSelector('button[type="submit"]');

    const cta = await hitArea(page, 'button[type="submit"]');
    const input = await hitArea(page, 'input[name="email"]');

    report("CTA del login", cta);
    report("input del login", input);

    // The control keeps the density of DESIGN.md §4 and the tap reaches 44.
    expect(cta.drawn.height).toBeCloseTo(32, 0);
    expect(cta.hit.height).toBeGreaterThanOrEqual(44);
    expect(input.drawn.height).toBeCloseTo(32, 0);
    expect(input.hit.height).toBeGreaterThanOrEqual(44);

    await page.screenshot({
      path: join(SHOTS, "login-phone-light.png"),
      fullPage: true,
    });
  });

  test("el login en oscuro y en el ancho de escritorio", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/login");
    await page.waitForSelector('button[type="submit"]');

    const cta = await hitArea(page, 'button[type="submit"]');
    report("CTA del login (oscuro)", cta);
    expect(cta.hit.height).toBeGreaterThanOrEqual(44);

    await page.screenshot({
      path: join(SHOTS, "login-phone-dark.png"),
      fullPage: true,
    });

    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/login");
    await page.screenshot({
      path: join(SHOTS, "login-desktop-light.png"),
      fullPage: true,
    });
  });

  test("el código de seis dígitos: las celdas son de 44 px en la pantalla chica", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/login");
    await page.waitForSelector('input[name="email"]');

    const email = `touch-${Date.now()}@example.com`;
    await page.getByRole("textbox", { name: /email/i }).fill(email);
    await page.getByRole("button", { name: /enviar código/i }).click();
    await page.waitForURL(/\/login-verification/);
    await page.waitForSelector('[data-testid="otp-cell-0"]');

    const cell = await hitArea(page, '[data-testid="otp-cell-0"]');
    const verify = await hitArea(page, '[data-testid="verify-code"]');

    report("celda del código", cell);
    report("botón de verificar", verify);

    expect(cell.drawn.height).toBeCloseTo(44, 0);
    expect(cell.hit.height).toBeGreaterThanOrEqual(44);
    expect(verify.hit.height).toBeGreaterThanOrEqual(44);

    await page.screenshot({
      path: join(SHOTS, "otp-phone-light.png"),
      fullPage: true,
    });
  });

  test("el shell: la navegación y el botón de tema llegan a 44 px en la pantalla chica", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await login(page, `touch-shell-${Date.now()}@example.com`);

    const nav = await hitArea(page, '[data-testid="sidebar-nav-/dashboard"]');
    const theme = await hitArea(page, '[data-testid="topbar-theme"]');

    report("item de navegación", nav);
    report("botón de tema", theme);

    expect(nav.hit.height).toBeGreaterThanOrEqual(44);
    expect(theme.hit.width).toBeGreaterThanOrEqual(44);
    expect(theme.hit.height).toBeGreaterThanOrEqual(44);

    await page.screenshot({
      path: join(SHOTS, "shell-phone-light.png"),
      fullPage: true,
    });
  });

  test("apariencia: la pantalla se ve en claro y en oscuro, en los dos anchos", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await login(page, `touch-appearance-${Date.now()}@example.com`);
    await page.goto("/config?tab=apariencia");
    await page.getByTestId("config-appearance").waitFor();

    await page.screenshot({
      path: join(SHOTS, "appearance-phone-light.png"),
      fullPage: true,
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await page.getByTestId("config-appearance").waitFor();
    await page.screenshot({
      path: join(SHOTS, "appearance-phone-dark.png"),
      fullPage: true,
    });

    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ colorScheme: "light" });
    await page.reload();
    await page.getByTestId("config-appearance").waitFor();
    await page.screenshot({
      path: join(SHOTS, "appearance-desktop-light.png"),
      fullPage: true,
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await page.getByTestId("config-appearance").waitFor();
    await page.screenshot({
      path: join(SHOTS, "appearance-desktop-dark.png"),
      fullPage: true,
    });
  });

  test("el tirador que redimensiona la barra se ve en reposo", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await login(page, `touch-grip-${Date.now()}@example.com`);

    const grip = page.getByTestId("sidebar-resize-grip");
    await expect(grip).toBeVisible();

    const contrast = await page.evaluate(() => {
      const grip = document.querySelector('[data-testid="sidebar-resize-grip"]');
      const sidebar = document.querySelector('[data-testid="app-sidebar"]');
      if (!grip || !sidebar) throw new Error("The grip or the sidebar is missing");
      const style = getComputedStyle(grip);
      const background = getComputedStyle(sidebar).backgroundColor;
      return { color: style.backgroundColor, background };
    });

    console.log(`grip: ${contrast.color} over the sidebar ${contrast.background}`);

    await page.screenshot({
      path: join(SHOTS, "sidebar-grip-desktop-light.png"),
      fullPage: false,
    });
  });
});
