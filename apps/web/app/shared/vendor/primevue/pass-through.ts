/**
 * The pass-through of the app: the two radii Aura has no token for.
 *
 * `DESIGN.md` §4 fixes 12 px for tables, panels and the drawer, but the
 * stylesheets of `DataTable` and `Drawer` read no radius at all, so the
 * preset cannot express it (`odd/tasks/prd-v5-primevue-spike.md`, L7: these
 * are the only two legitimate pass-throughs the spike found).
 *
 * It is global, through the module's `importPT`, and not a wrapper around the
 * components: PrimeVue's own mechanism merges it with whatever `pt` a call
 * site passes, so every consumer gets the radius without a screen repeating
 * it and without the app owning component machinery of its own.
 */

/** The options a section of a pass-through receives. */
interface PassThroughOptions {
  instance?: { position?: string };
}

/**
 * The drawer is attached to one edge of the screen: only the corners of the
 * open side are rounded, or the page would show through the other two.
 */
const DRAWER_CORNERS: Record<string, string> = {
  left: "0 var(--radius-xl) var(--radius-xl) 0",
  right: "var(--radius-xl) 0 0 var(--radius-xl)",
  top: "0 0 var(--radius-xl) var(--radius-xl)",
  bottom: "var(--radius-xl) var(--radius-xl) 0 0",
  full: "0",
};

export default {
  datatable: {
    root: {
      style: {
        borderRadius: "var(--radius-xl)",
        // The table paints its header over the root, so the root has to clip
        // it for the corners to read as corners.
        overflow: "hidden",
      },
    },
  },
  drawer: {
    root: ({ instance }: PassThroughOptions) => ({
      style: {
        borderRadius:
          DRAWER_CORNERS[instance?.position ?? "left"] ?? DRAWER_CORNERS.left,
      },
    }),
  },
};
