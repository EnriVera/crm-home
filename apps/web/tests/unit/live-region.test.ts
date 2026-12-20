import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The announcement surface of the feedback layer (F50, T5, S8).
 *
 * A save, a delete or an error is silent to a screen reader until the app
 * writes it into a live region. The composable owns two regions that live
 * outside the component tree, because assistive tech only announces a change
 * inside a region that was already in the document when the text changed.
 */

type Announcer = typeof import("~/shared/composables/use-announcer");

const POLITE_ID = "live-region-polite";
const ASSERTIVE_ID = "live-region-assertive";

async function load(): Promise<Announcer> {
  vi.resetModules();
  return await import("~/shared/composables/use-announcer");
}

/** Lets the region write its message (it happens in a later task). */
function flush(): Promise<void> {
  return new Promise((done) => setTimeout(done, 0));
}

function region(id: string): HTMLElement {
  const node = document.getElementById(id);
  expect(node, `the region #${id} is missing`).not.toBeNull();
  return node as HTMLElement;
}

describe("the live regions of the app (F50)", () => {
  beforeEach(() => {
    document.getElementById(POLITE_ID)?.remove();
    document.getElementById(ASSERTIVE_ID)?.remove();
  });

  afterEach(() => {
    document.getElementById(POLITE_ID)?.remove();
    document.getElementById(ASSERTIVE_ID)?.remove();
  });

  it("creates both regions, hidden from the layout and atomic", async () => {
    await load();

    const polite = region(POLITE_ID);
    const assertive = region(ASSERTIVE_ID);

    expect(polite.getAttribute("aria-live")).toBe("polite");
    expect(assertive.getAttribute("aria-live")).toBe("assertive");
    for (const node of [polite, assertive]) {
      expect(node.getAttribute("aria-atomic")).toBe("true");
      expect(node.style.position).toBe("absolute");
      expect(node.style.width).toBe("1px");
      expect(node.style.height).toBe("1px");
      expect(node.style.overflow).toBe("hidden");
    }
  });

  it("announces a message in the polite region", async () => {
    const { announce } = await load();

    announce("Cliente guardado");
    await flush();

    expect(region(POLITE_ID).textContent).toBe("Cliente guardado");
    expect(region(ASSERTIVE_ID).textContent).toBe("");
  });

  it("announces an error in the assertive region", async () => {
    const { announce } = await load();

    announce("No pudimos guardar", { politeness: "assertive" });
    await flush();

    expect(region(ASSERTIVE_ID).textContent).toBe("No pudimos guardar");
    expect(region(POLITE_ID).textContent).toBe("");
  });

  it("clears the region before writing, so the same message is announced twice", async () => {
    const { announce } = await load();

    announce("Cliente guardado");
    await flush();
    expect(region(POLITE_ID).textContent).toBe("Cliente guardado");

    announce("Cliente guardado");
    expect(region(POLITE_ID).textContent).toBe("");
    await flush();
    expect(region(POLITE_ID).textContent).toBe("Cliente guardado");
  });

  it("keeps one region per politeness, without duplicating them", async () => {
    const { announce } = await load();

    announce("Uno");
    await flush();
    announce("Dos");
    await flush();

    expect(document.querySelectorAll(`#${POLITE_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${ASSERTIVE_ID}`)).toHaveLength(1);
  });

  it("ignores an empty message", async () => {
    const { announce } = await load();

    announce("   ");
    await flush();

    expect(region(POLITE_ID).textContent).toBe("");
  });

  it("exposes the one-liner through useAnnouncer", async () => {
    const { useAnnouncer } = await load();

    const { announce } = useAnnouncer();
    announce("Listo");
    await flush();

    expect(region(POLITE_ID).textContent).toBe("Listo");
  });
});
