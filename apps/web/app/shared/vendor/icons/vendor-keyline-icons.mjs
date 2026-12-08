/**
 * Vendoring script for the Keyline Icons subset (PRD-v5 S11, DESIGN.md:219-225).
 *
 * The app must never call the Iconify API at runtime, so the icons it uses are
 * copied out of the devDependency `@iconify-json/keyline-icons` into
 * `keyline-icons.ts`, next to this script. Run it from `apps/web`:
 *
 *   bun run vendor:icons
 *
 * This file is the only place where the Phosphor -> Keyline mapping lives: it
 * writes both the closed union of icon names and the vendored collection, and
 * it fails when the barrel and the mapping drift apart.
 *
 * It is a build-time script: nothing in the app imports it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const SOURCE_PACKAGE = "@iconify-json/keyline-icons";
const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT_FILE = join(HERE, "keyline-icons.ts");
const BARREL_FILE = join(HERE, "index.ts");

/**
 * The export names of the barrel do not change (S11: "the 39 icons currently
 * re-exported keep their export names so consumers do not change"), so every
 * name below is the Keyline icon that stands behind it.
 *
 * Most of them are the same drawing in the other set. The ones that needed a
 * judgement call are marked; the reason is in the table below.
 *
 *   PhBank            -> landmark      Keyline has no bank: `landmark` is the
 *                                    classical building with columns.
 *   PhCashRegister    -> calculator    Keyline has no till: `calculator` is the
 *                                    closest to a cash register.
 *   PhKanban          -> columns-3     Keyline has no board: three columns are
 *                                    the kanban board.
 *   PhListBullets     -> list-bullet-indent
 *                                    Keyline only ships the indented bullet
 *                                    list.
 *   PhPencilSimple    -> pen           Keyline has no pencil: `pen` is the
 *                                    drawing/pen of the set.
 *   PhTrash           -> bin           Keyline's `delete` is an eraser, so the
 *                                    wastebasket `bin` is the trash can.
 *   PhArrowCounterClockwise -> refresh-ccw
 *                                    Same counter-clockwise arrow, drawn as a
 *                                    full circle.
 *   PhDotsThree       -> more-vertical Three vertical dots.
 *   PhGear            -> settings      The gear of the set.
 */
const ICON_MAP = {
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

/** Indent every line but the first, so the block lines up in the file. */
function indent(text, spaces) {
  const pad = " ".repeat(spaces);
  return text.split("\n").join(`\n${pad}`);
}

const source = require(`${SOURCE_PACKAGE}/icons.json`);

const names = [...new Set(Object.values(ICON_MAP))].sort();

const icons = {};
for (const name of names) {
  const icon = source.icons[name];
  if (!icon) {
    throw new Error(`${SOURCE_PACKAGE} has no icon "${name}"`);
  }
  icons[name] = { body: icon.body };
}

// The barrel and the mapping must agree: a name that only lives in one of them
// would break a consumer silently.
const barrel = readFileSync(BARREL_FILE, "utf8");
const exported = [...barrel.matchAll(/export const (Ph\w+) =/g)].map((match) => match[1]);
const missing = Object.keys(ICON_MAP).filter((name) => !exported.includes(name));
const extra = exported.filter((name) => !(name in ICON_MAP));
if (missing.length > 0 || extra.length > 0) {
  throw new Error(
    `the barrel and the mapping drifted apart (missing: ${missing.join(", ") || "none"}; unexpected: ${extra.join(", ") || "none"})`,
  );
}

const file = `/**
 * The vendored Keyline Icons subset — GENERATED FILE, do not edit by hand.
 *
 * Source: ${SOURCE_PACKAGE} (MIT). Regenerate it with \`bun run vendor:icons\`
 * (app/shared/vendor/icons/vendor-keyline-icons.mjs).
 *
 * The SVG bodies are local on purpose: the app never calls the Iconify API
 * (DESIGN.md:219-225). Only the base stroke variant is vendored, never the
 * -duotone, -fill, -sharp or -two-tone ones (DESIGN.md:220).
 */

/** The closed union of the Keyline icons the app uses. */
export const KEYLINE_ICON_NAMES = ${JSON.stringify(names, null, 2)} as const;

/** The name of any vendored Keyline icon. */
export type IconName = (typeof KEYLINE_ICON_NAMES)[number];

/**
 * The export names kept from the Phosphor barrel and the Keyline icon behind
 * each one. The export names do not change, so no consumer file changes (S11).
 */
export const ICON_MAP = ${JSON.stringify(ICON_MAP, null, 2)} as const satisfies Record<string, IconName>;

/** The vendored collection, registered with addCollection() from @iconify/vue. */
export const KEYLINE_COLLECTION = {
  prefix: "${source.prefix}",
  width: ${source.width},
  height: ${source.height},
  icons: ${indent(JSON.stringify(icons, null, 2), 2)},
} as const;
`;

writeFileSync(OUTPUT_FILE, file);
console.log(
  `vendored ${names.length} Keyline icons into ${OUTPUT_FILE} (${exported.length} export names)`,
);
