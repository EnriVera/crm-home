import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/**
 * The radio groups of Apariencia (R-32).
 *
 * The group is announced as one unit, so the keyboard has to handle it as
 * one: a single tab stop per group and the arrows moving the selection
 * inside it.
 */
test("las flechas mueven la selección dentro de cada grupo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, `appearance-keys-${Date.now()}@example.com`);
  await page.goto("/config?tab=apariencia");
  await page.getByTestId("config-appearance").waitFor();

  const theme = page.getByTestId("config-theme-system");
  await theme.focus();
  await expect(theme).toBeFocused();

  // The group is one tab stop: only the checked radio keeps the focus.
  await expect(page.getByTestId("config-theme-system")).toHaveAttribute(
    "tabindex",
    "0",
  );
  await expect(page.getByTestId("config-theme-light")).toHaveAttribute(
    "tabindex",
    "-1",
  );

  await page.keyboard.press("ArrowRight");

  await expect(page.getByTestId("config-theme-light")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByTestId("config-theme-light")).toBeFocused();
  await expect(page.getByTestId("config-theme-light")).toHaveAttribute(
    "tabindex",
    "0",
  );

  // The palette group answers the same way.
  const palette = page.getByTestId("config-palette-neutro");
  await palette.focus();
  await page.keyboard.press("ArrowRight");

  await expect(page.getByTestId("config-palette-nord")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByTestId("config-palette-nord")).toBeFocused();
});
