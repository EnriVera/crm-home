import { describe, expect, test } from "bun:test";
import { createServer, type Socket } from "node:net";
import { resolve } from "node:path";
import {
  UsageError,
  domClickBlocker,
  isStaleGeometryClickError,
  mailpitCode,
  parseCli,
} from "./moli-flow";

const ROOT = resolve(import.meta.dir, "../../../..");
const FLOW = resolve(import.meta.dir, "moli-flow.ts");
const CLEANUP = resolve(ROOT, "apps/web/tests/e2e/cleanup.ts");

async function run(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

async function within<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

describe("parseCli", () => {
  test("takes the tape path even when option values come before it", () => {
    const cli = parseCli([
      "--base",
      "http://127.0.0.1:5175",
      "--budget",
      "5000",
      "--cdp",
      "http://127.0.0.1:9222",
      "apps/web/tests/moli/login.json",
    ]);
    expect(cli.tapePath).toBe("apps/web/tests/moli/login.json");
    expect(cli.base).toBe("http://127.0.0.1:5175");
    expect(cli.budget).toBe("5000");
    expect(cli.cdp).toBe("http://127.0.0.1:9222");
  });

  test("rejects an invocation with no tape", () => {
    expect(() => parseCli(["--base", "http://127.0.0.1:5175"])).toThrow(UsageError);
  });

  test("rejects an invocation with more than one tape", () => {
    expect(() => parseCli(["a.json", "b.json"])).toThrow(UsageError);
  });

  test("accepts probe mode without a tape", () => {
    const cli = parseCli(["--probe", "[data-testid=clients-new]", "--url", "/clients"]);
    expect(cli.probe).toBe("[data-testid=clients-new]");
    expect(cli.url).toBe("/clients");
    expect(cli.tapePath).toBeUndefined();
  });

  test("rejects a value flag with no value", () => {
    expect(() => parseCli(["--base", "--budget", "1000", "flow.json"])).toThrow(UsageError);
  });

  test("keeps tape-first invocations and the boolean --json flag working", () => {
    const cli = parseCli([
      "apps/web/tests/moli/orbit.json",
      "--base",
      "http://localhost:5175",
      "--budget",
      "6000",
      "--json",
    ]);
    expect(cli.tapePath).toBe("apps/web/tests/moli/orbit.json");
    expect(cli.base).toBe("http://localhost:5175");
    expect(cli.budget).toBe("6000");
    expect(cli.json).toBe(true);
  });
});

describe("moli-flow CLI usage", () => {
  test("an option before the tape does not become the tape path", async () => {
    const result = await run([
      FLOW,
      "--base",
      "http://127.0.0.1:5175",
      "/nonexistent/flow.json",
    ]);
    const output = result.stdout + result.stderr;
    expect(result.exitCode).not.toBe(0);
    expect(output).toContain("/nonexistent/flow.json");
    expect(output).not.toContain("http://127.0.0.1:5175");
  });

  test("no tape exits 2 with a usage message", async () => {
    const result = await run([FLOW, "--base", "http://127.0.0.1:5175"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("moli-flow:");
  });

  test("more than one tape exits 2", async () => {
    const result = await run([FLOW, "/nonexistent/a.json", "/nonexistent/b.json"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("expected one tape");
  });

  test("--help prints usage and exits 0", async () => {
    const result = await run([FLOW, "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("usage: moli-flow.ts");
  });
});

describe("isStaleGeometryClickError", () => {
  test("recognises the missing painted geometry after a route change", () => {
    const error = new Error(
      [
        "locator.click: Timeout 400ms exceeded.",
        "Call log:",
        "  - waiting for locator('[data-testid=clients-new]')",
        '  - locator resolved to <button data-testid="clients-new">Nuevo</button>',
        "  - attempting click action",
        "    - scrolling into view if needed",
        "    - done scrolling",
        "    - element is not visible",
        "    - retrying click action",
      ].join("\n"),
    );
    expect(isStaleGeometryClickError(error)).toBe(true);
  });

  test("does not treat an overlay intercepting pointer events as missing geometry", () => {
    const error = new Error(
      [
        "locator.click: Timeout 400ms exceeded.",
        "Call log:",
        "  - waiting for locator('[data-testid=clients-new]')",
        '  - locator resolved to <button data-testid="clients-new">Nuevo</button>',
        "  - attempting click action",
        "  - waiting for element to be visible, enabled and stable",
        "  - element is visible, enabled and stable",
        "  - scrolling into view if needed",
        "  - done scrolling",
        '  - <div class="drawer-overlay">…</div> from <div class="drawer">…</div> subtree intercepts pointer events',
        "  - retrying click action",
      ].join("\n"),
    );
    expect(isStaleGeometryClickError(error)).toBe(false);
  });

  test("does not treat a disabled control as missing geometry", () => {
    const error = new Error(
      [
        "locator.click: Timeout 400ms exceeded.",
        "Call log:",
        "  - waiting for element to be visible, enabled and stable",
        "  - element is not enabled",
        "  - retrying click action",
      ].join("\n"),
    );
    expect(isStaleGeometryClickError(error)).toBe(false);
  });

  test("does not treat a non-timeout error as missing geometry", () => {
    expect(
      isStaleGeometryClickError(new Error("Error: Element is not attached to the DOM")),
    ).toBe(false);
  });
});

describe("mailpitCode", () => {
  test("aborts a stalled Mailpit request at its budget", async () => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => undefined);
      // Accept the connection and never answer.
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const started = performance.now();
      let failure: unknown;
      try {
        await within(
          mailpitCode("stall@example.com", 120, `http://127.0.0.1:${port}`),
          700,
          "mailpitCode did not respect its timeout",
        );
      } catch (error) {
        failure = error;
      }
      const elapsed = performance.now() - started;
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toContain(
        "no code for stall@example.com within 120 ms",
      );
      expect(elapsed).toBeLessThan(700);
    } finally {
      for (const socket of sockets) socket.destroy();
      server.close();
    }
  });
});

describe("cleanup CLI", () => {
  const offlineDb = {
    DATABASE_URL: "postgres://crm:crm@127.0.0.1:1/crm_home",
    PGCONNECT_TIMEOUT: "1",
  };

  test("a missing --prefix value is a usage error, not an undefined prefix", async () => {
    const result = await run([CLEANUP, "--prefix"], offlineDb);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--prefix");
    expect(result.stdout).not.toContain("undefined");
  });

  test("reports failure and exits nonzero when the database is unavailable", async () => {
    const result = await run([CLEANUP, "--prefix", "moli"], offlineDb);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).not.toContain("cleanup ok");
    expect(result.stderr).toContain("cleanup failed");
    expect(result.stderr).toContain("moli");
  });

  test("keeps the default e2e prefix when --prefix is omitted", async () => {
    const result = await run([CLEANUP], offlineDb);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("cleanup failed (e2e-*)");
  });
});

describe("domClickBlocker", () => {
  test("lets an actionable control through", () => {
    expect(domClickBlocker({ disabled: false, ariaDisabled: null })).toBeNull();
  });

  test("blocks a disabled control: a DOM click would report a click nobody could make", () => {
    expect(domClickBlocker({ disabled: true, ariaDisabled: null })).toContain(
      "disabled",
    );
  });

  test("blocks an aria-disabled control", () => {
    expect(domClickBlocker({ disabled: false, ariaDisabled: "true" })).toContain(
      "aria-disabled",
    );
  });

  test("blocks a control whose state could not be read", () => {
    expect(domClickBlocker(null)).toContain("unknown");
  });
});
