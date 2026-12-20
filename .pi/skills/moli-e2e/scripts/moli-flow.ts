#!/usr/bin/env bun
/**
 * moli-flow: replay a recorded click tape against a page served by `moli serve`.
 *
 * The point of a tape is speed. An agent explores the UI once (snapshot, probe,
 * screenshot), writes the selectors it found into a JSON tape, and every later
 * run replays that tape without re-reading the DOM: one browser session, no
 * model in the loop, per-step timing and a hard time budget.
 *
 * Usage:
 *   moli serve --port 9222 --layout            # start the engine once
 *   bun .pi/skills/moli-e2e/scripts/moli-flow.ts apps/web/tests/moli/login.json
 *
 * Flags:
 *   --base <url>        override the tape's baseUrl
 *   --cdp <url>         CDP endpoint (default http://127.0.0.1:9222)
 *   --budget <ms>       override the tape's budgetMs (0 disables the check)
 *   --shot <mode>       on-fail (default) | always | never
 *   --json              print a machine-readable result
 *   --probe <selector>  with --url, print how a selector resolves and exit
 *   --url <path>        page to open for --probe (default /)
 *
 * Exit codes: 0 pass, 1 a step failed or the budget was exceeded, 2 usage or
 * connection error.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

interface Step {
  id?: string;
  do: string;
  soft?: boolean;
  skipIf?: { selector: string; visible?: boolean };
  [key: string]: unknown;
}

interface Tape {
  name: string;
  baseUrl?: string;
  budgetMs?: number;
  clickTimeoutMs?: number;
  freshSession?: boolean;
  vars?: Record<string, string>;
  steps: Step[];
}

interface StepResult {
  index: number;
  verb: string;
  label: string;
  ms: number;
  ok: boolean;
  skipped?: boolean;
  note?: string;
  error?: string;
}

const args = process.argv.slice(2);
const tapePath = args.find((arg) => !arg.startsWith("--"));
const flag = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};
const has = (name: string): boolean => args.includes(`--${name}`);

const CDP_URL = flag("cdp") ?? process.env.MOLI_CDP_URL ?? "http://127.0.0.1:9222";
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";
const SHOT_MODE = flag("shot") ?? "on-fail";
const SHOT_DIR = resolve(process.cwd(), ".moli-flow");

function die(message: string, code = 2): never {
  console.error(`moli-flow: ${message}`);
  process.exit(code);
}

function interpolate(value: string, vars: Record<string, string>): string {
  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const found = vars[name];
    if (found === undefined) die(`unknown variable {{${name}}}`);
    return found;
  });
}

async function mailpitCode(email: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listed = await fetch(`${MAILPIT_URL}/api/v1/messages?limit=200`);
    if (!listed.ok) die(`mailpit answered ${listed.status}`);
    const body = (await listed.json()) as {
      messages?: { ID: string; To?: { Address: string }[] }[];
    };
    const mine = (body.messages ?? []).find((message) =>
      message.To?.some((to) => to.Address === email),
    );
    if (mine) {
      const raw = await fetch(`${MAILPIT_URL}/api/v1/message/${mine.ID}`);
      const message = (await raw.json()) as { Text?: string };
      const code = message.Text?.match(/(?<!\d)(\d{6})(?!\d)/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code for ${email} within ${timeoutMs} ms (mailpit ${MAILPIT_URL})`);
}

async function runProbe(): Promise<never> {
  const selector = flag("probe")!;
  const url = flag("url") ?? "/";
  const browser = await chromium.connectOverCDP(CDP_URL).catch((error) => {
    die(`cannot reach CDP at ${CDP_URL}: ${error.message}`);
  });
  const page = browser.contexts()[0].pages()[0] ?? (await browser.contexts()[0].newPage());
  const base = flag("base") ?? process.env.E2E_BASE_URL ?? "http://localhost:5175";
  await page.goto(new URL(url, base).toString(), { waitUntil: "domcontentloaded" });
  const locator = page.locator(selector);
  const count = await locator.count();
  console.log(`url      ${page.url()}`);
  console.log(`selector ${selector}`);
  console.log(`matches  ${count}`);
  for (let i = 0; i < Math.min(count, 3); i += 1) {
    const html = await locator.nth(i).evaluate((el) => el.outerHTML);
    console.log(`  [${i}] ${html.replace(/\s+/g, " ").slice(0, 220)}`);
  }
  await browser.close().catch(() => {});
  process.exit(count > 0 ? 0 : 1);
}

if (has("probe")) await runProbe();

if (!tapePath) die("usage: moli-flow.ts <tape.json> [--base url] [--budget ms]");
const tape = (await Bun.file(tapePath).json()) as Tape;
if (!Array.isArray(tape.steps) || tape.steps.length === 0) die(`${tapePath}: no steps`);

const baseUrl = flag("base") ?? tape.baseUrl ?? process.env.E2E_BASE_URL ?? "http://localhost:5175";
const budgetMs = Number(flag("budget") ?? tape.budgetMs ?? 15_000);
// How long a hit-tested click waits before the DOM click fallback takes over.
const clickTimeoutMs = Number(tape.clickTimeoutMs ?? 400);

// Variables: `$unique` expands to a fresh address so repeated runs never share
// a user; anything else is literal or interpolated.
const vars: Record<string, string> = {};
for (const [key, raw] of Object.entries(tape.vars ?? {})) {
  vars[key] =
    raw === "$unique"
      ? `moli-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`
      : interpolate(raw, vars);
}

const browser = await chromium.connectOverCDP(CDP_URL).catch((error) => {
  die(`cannot reach CDP at ${CDP_URL} (is \`moli serve\` running?): ${error.message}`);
});
const context = browser.contexts()[0] ?? (await browser.newContext());
if (tape.freshSession) await context.clearCookies();
// Always a fresh tab: an old page left over in the shared context may hold a
// stale app instance or another route. Cookies stay in the context, so a
// session opened by an earlier tape still skips the login.
const page = await context.newPage();
page.setDefaultTimeout(10_000);

const results: StepResult[] = [];
const startedAt = Date.now();
let failure: string | undefined;
let lastNote: string | undefined;

async function screenshot(name: string): Promise<string> {
  mkdirSync(SHOT_DIR, { recursive: true });
  const path = `${SHOT_DIR}/${name}.png`;
  await page.screenshot({ path, fullPage: false });
  return path;
}

for (const [index, step] of tape.steps.entries()) {
  const verb = step.do;
  const label = step.id ?? describe(step);
  const began = performance.now();

  if (step.skipIf) {
    const skipLocator = page.locator(interpolate(step.skipIf.selector, vars));
    const visible = await skipLocator
      .first()
      .isVisible()
      .catch(() => false);
    if (visible === (step.skipIf.visible ?? true)) {
      results.push({ index, verb, label, ms: 0, ok: true, skipped: true });
      continue;
    }
  }

  lastNote = undefined;
  try {
    await execute(step);
    const ms = Math.round(performance.now() - began);
    results.push({ index, verb, label, ms, ok: true, note: lastNote });
    if (SHOT_MODE === "always") await screenshot(`${tape.name}-${index + 1}-${verb}`);
  } catch (error) {
    const ms = Math.round(performance.now() - began);
    const message = error instanceof Error ? error.message : String(error);
    results.push({ index, verb, label, ms, ok: false, error: message.split("\n")[0] });
    // A soft step does not stop the tape, but it is still a failed step.
    if (step.soft) {
      failure ??= message.split("\n")[0];
      continue;
    }
    failure = message.split("\n")[0];
    if (SHOT_MODE !== "never") {
      const shot = await screenshot(`${tape.name}-fail-${index + 1}`).catch(() => undefined);
      if (shot) failure += ` (shot ${shot})`;
    }
    break;
  }
}

async function execute(step: Step): Promise<void> {
  const selector = step.selector as string | undefined;
  const timeout = Number(step.timeoutMs ?? 10_000);
  switch (step.do) {
    case "goto": {
      const target = new URL(interpolate(step.url as string, vars), baseUrl).toString();
      await page.goto(target, { waitUntil: "domcontentloaded", timeout });
      return;
    }
    case "click": {
      const locator = page.locator(interpolate(selector!, vars));
      const target = step.nth === undefined ? locator.first() : locator.nth(Number(step.nth));
      if (step.dom) {
        await target.evaluate((el) => (el as HTMLElement).click());
        lastNote = "dom-click";
        return;
      }
      try {
        await target.click({ timeout: Number(step.timeoutMs ?? clickTimeoutMs) });
      } catch (error) {
        // Moli paints layout on demand: after a client-side route change an
        // element is mounted but has no box yet, so hit-testing gives up. Fall
        // back to the same DOM click the element receives from a person, and
        // say so in the report instead of hiding the difference.
        await target.evaluate((el) => (el as HTMLElement).click());
        lastNote = "dom-click";
      }
      return;
    }
    case "fill": {
      const locator = page.locator(interpolate(selector!, vars)).first();
      await locator.fill(interpolate(String(step.value), vars), { timeout });
      return;
    }
    case "keys": {
      // Focus one element and type into it, for inputs that spread characters
      // across cells (OTP) instead of taking a whole value in one fill. Focus
      // is used instead of click because it needs no painted box, and Moli
      // reports no geometry for those cells.
      const locator = page.locator(interpolate(selector!, vars)).first();
      if (step.click) await locator.click({ timeout });
      else await locator.focus({ timeout });
      await page.keyboard.type(interpolate(String(step.text), vars), { delay: Number(step.delayMs ?? 5) });
      return;
    }
    case "press": {
      const key = String(step.key);
      if (selector) await page.locator(interpolate(selector, vars)).first().press(key, { timeout });
      else await page.keyboard.press(key);
      return;
    }
    case "waitFor": {
      // `attached` is the default on purpose: Moli reports layout geometry on
      // demand, and after an SPA route change the cached geometry can report a
      // mounted element as invisible. Ask for `visible: true` only when the
      // tape really needs a painted box.
      const state = step.visible ? "visible" : "attached";
      await page.locator(interpolate(selector!, vars)).first().waitFor({ state, timeout });
      return;
    }
    case "waitForGone": {
      await page.locator(interpolate(selector!, vars)).first().waitFor({ state: "hidden", timeout });
      return;
    }
    case "waitForUrl": {
      await page.waitForURL(new RegExp(String(step.pattern)), { timeout });
      return;
    }
    case "expect": {
      const locator = page.locator(interpolate(selector!, vars)).first();
      await locator.waitFor({ state: step.visible ? "visible" : "attached", timeout });
      if (step.text !== undefined) {
        const wanted = interpolate(String(step.text), vars);
        const seen = (await locator.innerText()).trim();
        if (!seen.includes(wanted)) {
          throw new Error(`expected "${wanted}" inside ${selector}, saw "${seen.slice(0, 120)}"`);
        }
      }
      return;
    }
    case "expectGone": {
      const locator = page.locator(interpolate(selector!, vars)).first();
      await locator.waitFor({ state: "hidden", timeout });
      return;
    }
    case "expectUrl": {
      if (!new RegExp(String(step.pattern)).test(page.url())) {
        throw new Error(`expected url matching ${step.pattern}, at ${page.url()}`);
      }
      return;
    }
    case "otp": {
      const email = interpolate(String(step.email), vars);
      vars[String(step.var ?? "code")] = await mailpitCode(email, Number(step.timeoutMs ?? 15_000));
      return;
    }
    case "shot": {
      await screenshot(String(step.path ?? `${tape.name}-${step.do}`));
      return;
    }
    case "sleep": {
      console.warn(`moli-flow: tape contains a fixed sleep (${step.ms} ms); prefer waitFor`);
      await new Promise((r) => setTimeout(r, Number(step.ms)));
      return;
    }
    default:
      throw new Error(`unknown step verb "${step.do}"`);
  }
}

function describe(step: Step): string {
  const target = step.url ?? step.selector ?? step.pattern ?? step.email ?? "";
  return String(target);
}

const totalMs = Date.now() - startedAt;
const overBudget = budgetMs > 0 && totalMs > budgetMs;
const passed = failure === undefined && !overBudget;

if (has("json")) {
  console.log(JSON.stringify({ tape: tape.name, baseUrl, totalMs, budgetMs, passed, steps: results }, null, 1));
} else {
  const width = Math.max(...results.map((r) => r.label.length), 12);
  console.log(`moli-flow  ${tape.name}  base=${baseUrl}`);
  for (const result of results) {
    const state = result.skipped ? "skip" : result.ok ? "ok  " : "FAIL";
    const tail = result.error
      ? `  <- ${result.error}`
      : result.note
        ? `  (${result.note})`
        : "";
    console.log(
      ` ${String(result.index + 1).padStart(2)} ${state} ${result.verb.padEnd(12)} ${result.label.padEnd(width)} ${String(result.ms).padStart(6)} ms${tail}`,
    );
  }
  const budgetNote = budgetMs > 0 ? ` (budget ${budgetMs} ms)` : "";
  console.log(`total ${totalMs} ms${budgetNote}  ${passed ? "PASS" : "FAIL"}`);
  if (overBudget) console.error(`moli-flow: over budget by ${totalMs - budgetMs} ms`);
  if (failure) console.error(`moli-flow: ${failure}`);
}

// Close only the tab. `browser.close()` on a CDP connection would tear down
// Moli's browser and with it the session cookie every later tape reuses.
await page.close().catch(() => {});
process.exit(passed ? 0 : 1);
