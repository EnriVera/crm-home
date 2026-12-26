import { computed } from "vue";
// The router type comes from Nuxt's own useRouter: vue-router is installed twice
// (root and nested under nuxt) and the two Router types are not assignable.
type ShellRouter = ReturnType<typeof useRouter>;
import { screenLabelKey } from "~/composables/screen-label";
import { routes } from "~/router/routes";
import { useSidebarStore } from "~/stores/sidebar";
import { useThemeStore } from "~/stores/theme";

/**
 * The entries of the command palette (T8, S2, D4).
 *
 * The palette is the primary action surface of the product, so its list is
 * DERIVED from what the app has, never from a copy of it:
 *
 * - the screens come from `app/router/routes.ts` (the routes that need a
 *   session), and their names from `nav.*` through `screenLabelKey`;
 * - the creations come from the routes whose search schema opens a drawer
 *   (`drawer=new` is the URL contract of PRD-v4 §9.1);
 * - the actions are the ones the shell already owns: the theme and the
 *   column of sections.
 *
 * A screen added to the route table shows up here with no edit, and the
 * test of the palette walks the same table to prove it.
 */

/** The groups of the palette, in the order they are listed. */
export type PaletteGroup = "navigate" | "create" | "actions";

/** One line of the palette. */
export interface PaletteEntry {
  /** Stable id, derived from the thing it points at (`create:tasks`). */
  id: string;
  group: PaletteGroup;
  label: string;
  /** The screen the entry belongs to: the query filters by it too. */
  screen: string;
  run: () => void;
}

/**
 * The routes whose drawer creates a record, with the message that names it.
 *
 * The search schema of a route is the contract that says it HAS a create
 * drawer (`drawer`), not what the drawer creates: that is the module's own
 * message. The table is small on purpose and the test of the palette walks
 * the schemas to prove no route with a drawer is left out.
 */
const MODULE_CREATES = [
  { route: "tasks", labelKey: "tasks.new" },
  { route: "clients", labelKey: "clients.new" },
  { route: "incomes", labelKey: "incomes.new" },
  { route: "expenses", labelKey: "expenses.new" },
  { route: "transfers", labelKey: "transfers.new" },
] as const;

/**
 * The tabs of /config whose drawer creates a record.
 *
 * `config.vue` honours `drawer=new` only on the tabs that list records
 * (`LIST_TABS`, config.vue:104); the schema accepts the param on any tab,
 * so the enum alone cannot tell which ones create. The tab ids are the ones
 * of `configSearchSchema`, pinned by the test of the palette.
 */
const CONFIG_CREATE_TABS = [
  { tab: "estados", labelKey: "config.states.add" },
  { tab: "tipos", labelKey: "config.types.add" },
  { tab: "categorias", labelKey: "config.categorias.add" },
  { tab: "monedas", labelKey: "config.monedas.add" },
] as const;

/**
 * The router of the shell, when there is one.
 *
 * `useRouter` is a Nuxt auto-import: a test that renders the layout without
 * a router has no global to call, so the palette degrades to a list that
 * cannot travel instead of breaking the shell around it.
 */
function useOptionalRouter(): ShellRouter | undefined {
  try {
    return useRouter();
  } catch {
    return undefined;
  }
}

/** The screens of the shell: the routes that need a session. */
function shellRoutes() {
  return routes.filter(
    (route) => route.meta?.auth === true && typeof route.name === "string",
  );
}

export function usePaletteEntries() {
  const { t } = useI18n();
  const router = useOptionalRouter();
  const theme = useThemeStore();
  const sidebar = useSidebarStore();

  /** The name of a screen, or its route name when the message is missing. */
  function labelOf(routeName: string): string {
    const key = screenLabelKey(routeName);
    const label = t(key);
    // A missing message returns the key itself (the convention the sheet of
    // `?` already uses): a raw key is not a name for a person.
    return label === key ? routeName : label;
  }

  function travel(path: string, query: Record<string, string> = {}) {
    if (!router) return;
    void router.push({ path, query });
  }

  const navigate = computed<PaletteEntry[]>(() =>
    shellRoutes().map((route) => {
      const name = String(route.name);
      const label = labelOf(name);
      return {
        id: `navigate:${name}`,
        group: "navigate",
        label,
        screen: label,
        run: () => travel(route.path),
      };
    }),
  );

  const create = computed<PaletteEntry[]>(() => {
    const entries: PaletteEntry[] = [];

    for (const item of MODULE_CREATES) {
      const route = routes.find((candidate) => candidate.name === item.route);
      if (!route) continue;
      entries.push({
        id: `create:${item.route}`,
        group: "create",
        label: t(item.labelKey),
        screen: labelOf(item.route),
        run: () => travel(route.path, { drawer: "new" }),
      });
    }

    const config = routes.find((candidate) => candidate.name === "config");
    if (config) {
      for (const item of CONFIG_CREATE_TABS) {
        entries.push({
          id: `create:config:${item.tab}`,
          group: "create",
          label: t(item.labelKey),
          screen: labelOf("config"),
          run: () => travel(config.path, { tab: item.tab, drawer: "new" }),
        });
      }
    }

    return entries;
  });

  const actions = computed<PaletteEntry[]>(() => [
    {
      id: "action:theme",
      group: "actions",
      label: theme.isDark ? t("shell.themeToLight") : t("shell.themeToDark"),
      screen: t("app.name"),
      run: () => theme.setTheme(theme.isDark ? "light" : "dark"),
    },
    {
      id: "action:sidebar",
      group: "actions",
      label: sidebar.collapsed
        ? t("shell.sidebarExpand")
        : t("shell.sidebarCollapse"),
      screen: t("app.name"),
      run: () => sidebar.toggleCollapsed(),
    },
  ]);

  return computed<PaletteEntry[]>(() => [
    ...navigate.value,
    ...create.value,
    ...actions.value,
  ]);
}
