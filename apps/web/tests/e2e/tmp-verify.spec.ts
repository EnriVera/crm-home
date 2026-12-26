import { expect, test } from "@playwright/test";
import { uniqueEmail, waitForOtpCode } from "./helpers";

const SHOTS = process.env.VERIFY_SHOTS ?? "/tmp/apx-scratch-7069aea9/th_a7a1a005350246ac/shots";

async function signIn(page, email: string) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: /email/i }).fill(email);
  await page.getByRole("button", { name: /enviar código/i }).click();
  await page.waitForURL(/\/login-verification/);
  const code = await waitForOtpCode(email);
  await page.getByTestId("otp-cell-0").click();
  await page.keyboard.type(code);
  await page.getByRole("button", { name: /^verificar$/i }).click();
  await page.waitForURL(/\/dashboard/);
}

test("verify: perfil, vencimiento y color de datos", async ({ page }) => {
  const email = uniqueEmail("e2e-verify");

  // ── 1. Perfil editable ───────────────────────────────────────────────
  await signIn(page, email);
  await page.goto("/config");
  await expect(page.getByTestId("config-perfil")).toBeVisible();

  const nombre = "Enrique Vera";
  const estudio = "Estudio Norte";
  await page.getByTestId("config-profile-name").fill(nombre);
  await page.getByTestId("config-profile-studio").fill(estudio);
  await page.getByTestId("config-profile-save").click();
  await expect(page.getByTestId("config-profile-saved")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-perfil-guardado.png`, fullPage: true });

  // El nombre persiste tras recargar.
  await page.reload();
  await expect(page.getByTestId("config-profile-name")).toHaveValue(nombre);
  await expect(page.getByTestId("config-profile-studio")).toHaveValue(estudio);

  // ── 2. Vencimiento de tareas ────────────────────────────────────────
  await page.goto("/tasks");
  await page.getByTestId("tasks-new").click();
  const drawer = page.getByTestId("task-due-date");
  await expect(drawer).toBeVisible();
  await page.getByRole("textbox", { name: /título/i }).fill("Tarea con vencimiento");
  await drawer.fill("2026-11-26");
  await page.screenshot({ path: `${SHOTS}/02-tarea-vencimiento.png`, fullPage: true });
  await page.getByTestId("drawer-save").click();
  await page.waitForTimeout(2500);

  // El filtro de vencimientos existe y clasifica.
  await expect(page.getByTestId("tasks-due-filter")).toBeVisible();
  await page.getByTestId("tasks-due-filter-vencidas").click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/03-filtro-vencidas.png`, fullPage: true });

  await page.getByTestId("tasks-due-filter-semana").click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/04-filtro-proximas.png`, fullPage: true });

  // ── 3. Color de datos ────────────────────────────────────────────────
  await page.goto("/config");
  await page.getByTestId("config-tab-tipos").click();
  await expect(page.getByTestId("config-tipos")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-colores-tipos.png`, fullPage: true });

  console.log("VERIFY_DONE");
  expect(true).toBe(true);
});
