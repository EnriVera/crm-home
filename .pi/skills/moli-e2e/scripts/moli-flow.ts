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
 *   --help              print this usage and exit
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

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface CliOptions {
  help: boolean;
  json: boolean;
  tapePath?: string;
  probe?: string;
  url?: string;
  base?: string;
  cdp?: string;
  budget?: string;
  shot?: string;
}

const USAGE = `usage: moli-flow.ts <tape.json> [--base url] [--cdp url] [--budget ms] [--shot mode] [--json]
       moli-flow.ts --probe <selector> [--url path] [--base url] [--cdp url]`;

const VALUE_FLAGS = ["base", "cdp", "budget", "shot", "probe", "url"] as const;
const BOOLEAN_FLAGS = ["help", "json"] as const;

export function parseCli(argv: string[]): CliOptions {
  const values: Record<string, string> = {};
  const booleans = new Set<string>();
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const raw = arg.slice(2);
    const eq = raw.indexOf("=");
    const name = eq === -1 ? raw : raw.slice(0, eq);
    if ((BOOLEAN_FLAGS as readonly string[]).includes(name)) {
      if (eq !== -1) throw new UsageError(`--${name} takes no value`);
      booleans.add(name);
      continue;
    }
    if (!(VALUE_FLAGS as readonly string[]).includes(name)) {
      throw new UsageError(`unknown option --${name}`);
    }
    let value: string | undefined;
    if (eq !== -1) {
      value = raw.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new UsageError(`--${name} needs a value`);
      }
      value = next;
      i += 1;
    }
    if (value === undefined || value.length === 0) {
      throw new UsageError(`--${name} needs a value`);
    }
    values[name] = value;
  }
  const help = booleans.has("help");
  const json = booleans.has("json");
  if (help) return { help, json };
  const probe = values.probe;
  if (probe !== undefined) {
    if (positionals.length > 0) {
      throw new UsageError(`--probe takes no tape path (got ${positionals.join(" ")})`);
    }
    return {
      help,
      json,
      probe,
      url: values.url,
      base: values.base,
      cdp: values.cdp,
      budget: values.budget,
      shot: values.shot,
    };
  }
  if (positionals.length === 0) {
    throw new UsageError(`no tape named\n${USAGE}`);
  }
  if (positionals.length > 1) {
    throw new UsageError(
      `expected one tape, got ${positionals.length}: ${positionals.join(" ")}`,
    );
  }
  return {
    help,
    json,
    tapePath: positionals[0],
    url: values.url,
    base: values.base,
    cdp: values.cdp,
    budget: values.budget,
    shot: values.shot,
  };
}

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

/** What the runner needs to know about a control before it clicks it. */
export interface Actionability {
  disabled: boolean;
  ariaDisabled: string | null;
}

/**
 * Why a DOM click must not happen, or `null` when the control is actionable.
 *
 * A DOM click fires the handler without hit-testing, so a disabled control
 * would be reported as a click nobody could make: the false green this runner
 * exists to prevent. Both DOM paths (the explicit `dom` step and the stale
 * geometry fallback) ask this first.
 */
export function domClickBlocker(state: Actionability | null): string | null {
  if (state === null) return "the control could not be read, so its state is unknown";
  if (state.disabled) return "the control is disabled";
  if (state.ariaDisabled === "true") return "the control is aria-disabled";
  return null;
}

export function isStaleGeometryClickError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (!/Timeout \d+ms exceeded/i.test(message)) return false;
  if (/intercepts pointer events/i.test(message)) return false;
  if (/element is not (?:enabled|editable|stable|attached)/i.test(message)) return false;
  if (/strict mode violation/i.test(message)) return false;
  return /element is not visible/i.test(message);
}

export async function mailpitCode(
  email: string,
  timeoutMs: number,
  mailpitUrl = process.env.MAILPIT_URL ?? "http://localhost:8025",
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const timeoutError = () =>
    new Error(`no code for ${email} within ${timeoutMs} ms (mailpit ${mailpitUrl})`);
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw timeoutError();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const listed = await fetch(`${mailpitUrl}/api/v1/messages?limit=200`, {
        signal: controller.signal,
      });
      if (!listed.ok) die(`mailpit answered ${listed.status}`);
      const body = (await listed.json()) as {
        messages?: { ID: string; To?: { Address: string }[] }[];
      };
      const mine = (body.messages ?? []).find((message) =>
        message.To?.some((to) => to.Address === email),
      );
      if (mine) {
        const raw = await fetch(`${mailpitUrl}/api/v1/message/${mine.ID}`, {
          signal: controller.signal,
        });
        const message = (await raw.json()) as { Text?: string };
        const code = message.Text?.match(/(?<!\d)(\d{6})(?!\d)/)?.[1];
        if (code) return code;
      }
    } catch (error) {
      if (controller.signal.aborted) throw timeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    const left = deadline - Date.now();
    if (left <= 0) throw timeoutError();
    await new Promise((r) => setTimeout(r, Math.min(250, left)));
  }
}

async function runProbe(options: {
  selector: string;
  url: string;
  cdp: string;
  base: string;
}): Promise<never> {
  const browser = await chromium.connectOverCDP(options.cdp).catch((error) => {
    die(`cannot reach CDP at ${options.cdp}: ${error.message}`);
  });
  const context = browser.contexts()[0] ?? (await browser.newContext());
  // A fresh tab, same as the tape runner. Closing only this tab keeps Moli's
  // shared browser (and its session cookie) alive for later tapes and probes.
  const page = await context.newPage();
  await page.goto(new URL(options.url, options.base).toString(), { waitUntil: "domcontentloaded" });
  const locator = page.locator(options.selector);
  const count = await locator.count();
  console.log(`url      ${page.url()}`);
  console.log(`selector ${options.selector}`);
  console.log(`matches  ${count}`);
  for (let i = 0; i < Math.min(count, 3); i += 1) {
    const html = await locator.nth(i).evaluate((el) => el.outerHTML);
    console.log(`  [${i}] ${html.replace(/\s+/g, " ").slice(0, 220)}`);
  }
  await page.close().catch(() => {});
  process.exit(count > 0 ? 0 : 1);
}

async function runTape(cli: CliOptions): Promise<never> {
  const tapePath = cli.tapePath;
  if (!tapePath) die(`usage: moli-flow.ts <tape.json> [--base url] [--budget ms]`);
  const tape = (await Bun.file(tapePath).json()) as Tape;
  if (!Array.isArray(tape.steps) || tape.steps.length === 0) die(`${tapePath}: no steps`);

  const CDP_URL = cli.cdp ?? process.env.MOLI_CDP_URL ?? "http://127.0.0.1:9222";
  const SHOT_MODE = cli.shot ?? "on-fail";
  const SHOT_DIR = resolve(process.cwd(), ".moli-flow");
  const baseUrl = cli.base ?? tape.baseUrl ?? process.env.E2E_BASE_URL ?? "http://localhost:5175";
  const budgetMs = Number(cli.budget ?? tape.budgetMs ?? 15_000);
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
          // An explicit DOM click used to skip every check, so a disabled
          // control was "clicked" and the step passed. It has to be actionable.
          const state = await target
            .evaluate((el) => ({
              disabled: (el as HTMLElement).matches(":disabled"),
              ariaDisabled: el.getAttribute("aria-disabled"),
            }))
            .catch(() => null);
          const blocked = domClickBlocker(state);
          if (blocked) throw new Error(`${step.id ?? selector}: ${blocked}`);
          await target.evaluate((el) => (el as HTMLElement).click());
          lastNote = "dom-click";
          return;
        }
        try {
          await target.click({ timeout: Number(step.timeoutMs ?? clickTimeoutMs) });
        } catch (error) {
          // Only the documented missing-geometry case falls back: an overlay
          // intercepting, a disabled control or any other failure is a real
          // failed click and must stay a failure.
          if (!isStaleGeometryClickError(error)) throw error;
          const state = await target
            .evaluate((el) => ({
              disabled: (el as HTMLElement).matches(":disabled"),
              ariaDisabled: el.getAttribute("aria-disabled"),
            }))
            .catch(() => null);
          if (domClickBlocker(state)) throw error;
          // Moli paints layout on demand: after a client-side route change an
          // element is mounted but has no box yet, so hit-testing gives up. Fall
          // back to the same DOM click the element receives from a person, and
          // say so in the report instead of hiding the difference.
          await target.evaluate((el) => (el as HTMLElement).click());
          lastNote = "dom-click: stale geometry";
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

  const totalMs = Date.now() - startedAt;
  const overBudget = budgetMs > 0 && totalMs > budgetMs;
  const passed = failure === undefined && !overBudget;

  if (cli.json) {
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
}

export async function main(argv = process.argv.slice(2)): Promise<never> {
  let cli: CliOptions;
  try {
    cli = parseCli(argv);
  } catch (error) {
    if (error instanceof UsageError) die(error.message);
    throw error;
  }
  if (cli.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (cli.probe !== undefined) {
    return runProbe({
      selector: cli.probe,
      url: cli.url ?? "/",
      cdp: cli.cdp ?? process.env.MOLI_CDP_URL ?? "http://127.0.0.1:9222",
      base: cli.base ?? process.env.E2E_BASE_URL ?? "http://localhost:5175",
    });
  }
  return runTape(cli);
}

if (import.meta.main) {
  await main();
}
