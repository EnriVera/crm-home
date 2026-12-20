/**
 * The live regions of the app (F50). They sit outside the component tree
 * because a reader only announces a change inside a region already in the DOM.
 *
 *   announce("Cliente guardado");
 *   announce(t("config.drawer.saveError"), { politeness: "assertive" });
 */

export type Politeness = "polite" | "assertive";

export interface AnnounceOptions {
  /** `assertive` interrupts the reader: it is for errors, not for success. */
  politeness?: Politeness;
}

const REGION_IDS: Record<Politeness, string> = {
  polite: "live-region-polite",
  assertive: "live-region-assertive",
};

const regions = new Map<Politeness, HTMLElement>();

function createRegion(politeness: Politeness): HTMLElement {
  const node = document.createElement("div");
  node.id = REGION_IDS[politeness];
  node.setAttribute("aria-live", politeness);
  node.setAttribute("aria-atomic", "true");
  // Off-screen but still read: the message is for the reader, not the layout.
  node.style.position = "absolute";
  node.style.width = "1px";
  node.style.height = "1px";
  node.style.margin = "-1px";
  node.style.padding = "0";
  node.style.border = "0";
  node.style.overflow = "hidden";
  node.style.clipPath = "inset(50%)";
  node.style.whiteSpace = "nowrap";

  document.body.append(node);
  return node;
}

function region(politeness: Politeness): HTMLElement | null {
  if (typeof document === "undefined") return null;

  const existing = regions.get(politeness);
  if (existing?.isConnected) return existing;

  const node =
    document.getElementById(REGION_IDS[politeness]) ?? createRegion(politeness);
  regions.set(politeness, node);
  return node;
}

/** Both regions exist from the first import, before anything is announced. */
region("polite");
region("assertive");

export function announce(message: string, options: AnnounceOptions = {}): void {
  const text = message.trim();
  if (!text) return;

  const node = region(options.politeness ?? "polite");
  if (!node) return;

  node.textContent = "";
  // Clearing and writing in a later task is what makes the reader notice a
  // message announced twice in a row.
  setTimeout(() => {
    node.textContent = text;
  }, 0);
}

export function useAnnouncer(): { announce: typeof announce } {
  return { announce };
}
