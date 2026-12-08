import { addCollection, Icon } from "@iconify/vue/offline";
import { defineComponent, h, type PropType } from "vue";
import {
  ICON_MAP,
  KEYLINE_COLLECTION,
  type IconName,
} from "./keyline-icons";

/**
 * The icons of the app are Keyline Icons (PRD-v5 S11, DESIGN.md:219-225).
 *
 * The collection is vendored under this folder and registered here with
 * addCollection(), so the drawings are local: `@iconify/vue/offline` is the
 * build of the package without the API loader, and no icon ever reaches the
 * network.
 */
addCollection(KEYLINE_COLLECTION);

/**
 * Phosphor's weights, kept so the consumers that pass `weight` keep working.
 * Keyline ships a single base stroke variant (DESIGN.md:220), so the weight
 * does not change the drawing.
 */
type IconWeight =
  | "bold"
  | "fill"
  | "thin"
  | "light"
  | "regular"
  | "duotone";

/**
 * The props of the Phosphor icons, unchanged: `size` and `color` size and
 * paint the drawing, `mirrored` flips it and `weight` is accepted for
 * compatibility.
 */
function createIcon(name: IconName) {
  return defineComponent({
    name: `KeylineIcon${name.replace(/(^|-)([a-z])/g, (_, separator: string, letter: string) => letter.toUpperCase())}`,
    props: {
      size: {
        type: [String, Number] as PropType<string | number>,
        default: undefined,
      },
      weight: {
        // Accepted for compatibility with the Phosphor icons: Keyline has a
        // single base stroke variant, so the weight does not change anything.
        type: String as PropType<IconWeight>,
        default: undefined,
      },
      color: {
        type: String,
        default: undefined,
      },
      mirrored: {
        type: Boolean,
        default: undefined,
      },
    },
    setup(props) {
      return () => {
        const size = props.size ?? "1em";
        return h(Icon, {
          icon: `${KEYLINE_COLLECTION.prefix}:${name}`,
          width: size,
          height: size,
          ...(props.color === undefined ? {} : { color: props.color }),
          hFlip: props.mirrored === true,
        });
      };
    },
  });
}

/**
 * The export names of the Phosphor barrel, kept as they are so no consumer
 * file changes (S11). Each one draws the Keyline icon of ICON_MAP.
 */
export const PhArrowCounterClockwise = createIcon(
  ICON_MAP.PhArrowCounterClockwise,
);
export const PhArrowsLeftRight = createIcon(ICON_MAP.PhArrowsLeftRight);
export const PhBank = createIcon(ICON_MAP.PhBank);
export const PhCashRegister = createIcon(ICON_MAP.PhCashRegister);
export const PhCheck = createIcon(ICON_MAP.PhCheck);
export const PhCheckSquare = createIcon(ICON_MAP.PhCheckSquare);
export const PhClock = createIcon(ICON_MAP.PhClock);
export const PhCoins = createIcon(ICON_MAP.PhCoins);
export const PhDotsThree = createIcon(ICON_MAP.PhDotsThree);
export const PhEnvelope = createIcon(ICON_MAP.PhEnvelope);
export const PhGear = createIcon(ICON_MAP.PhGear);
export const PhInfo = createIcon(ICON_MAP.PhInfo);
export const PhKanban = createIcon(ICON_MAP.PhKanban);
export const PhLinkSimple = createIcon(ICON_MAP.PhLinkSimple);
export const PhList = createIcon(ICON_MAP.PhList);
export const PhListBullets = createIcon(ICON_MAP.PhListBullets);
export const PhMagnifyingGlass = createIcon(ICON_MAP.PhMagnifyingGlass);
export const PhMonitor = createIcon(ICON_MAP.PhMonitor);
export const PhMoon = createIcon(ICON_MAP.PhMoon);
export const PhPencilSimple = createIcon(ICON_MAP.PhPencilSimple);
export const PhPlay = createIcon(ICON_MAP.PhPlay);
export const PhPlus = createIcon(ICON_MAP.PhPlus);
export const PhShieldCheck = createIcon(ICON_MAP.PhShieldCheck);
export const PhSignOut = createIcon(ICON_MAP.PhSignOut);
export const PhSlidersHorizontal = createIcon(ICON_MAP.PhSlidersHorizontal);
export const PhSquare = createIcon(ICON_MAP.PhSquare);
export const PhSquaresFour = createIcon(ICON_MAP.PhSquaresFour);
export const PhSun = createIcon(ICON_MAP.PhSun);
export const PhTextB = createIcon(ICON_MAP.PhTextB);
export const PhTextItalic = createIcon(ICON_MAP.PhTextItalic);
export const PhTimer = createIcon(ICON_MAP.PhTimer);
export const PhTrash = createIcon(ICON_MAP.PhTrash);
export const PhTrendDown = createIcon(ICON_MAP.PhTrendDown);
export const PhTrendUp = createIcon(ICON_MAP.PhTrendUp);
export const PhUser = createIcon(ICON_MAP.PhUser);
export const PhUsers = createIcon(ICON_MAP.PhUsers);
export const PhWallet = createIcon(ICON_MAP.PhWallet);
export const PhX = createIcon(ICON_MAP.PhX);

export { ICON_MAP };
export type { IconName };
