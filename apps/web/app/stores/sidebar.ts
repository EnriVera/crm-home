import { defineStore } from "pinia";
import { computed, ref } from "vue";

/**
 * The metrics of the sidebar (DESIGN.md §4, docs/DESIGN.md §7).
 *
 * 232 px is the default width, the user drags it between 200 and 320 px, and
 * the collapsed state is 56 px of icons only.
 */
export const SIDEBAR_WIDTH = 232;
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 320;
export const SIDEBAR_COLLAPSED_WIDTH = 56;

/**
 * The preference lives in the browser, like the theme: the width the user
 * chose and the collapsed state survive a reload.
 */
const WIDTH_STORAGE_KEY = "sidebar_width";
const COLLAPSED_STORAGE_KEY = "sidebar_collapsed";

export const useSidebarStore = defineStore("sidebar", () => {
  /** The width the user chose, in pixels. */
  const width = ref(SIDEBAR_WIDTH);
  /** Collapsed: 56 px of icons only. */
  const collapsed = ref(false);

  /** The width the sidebar paints with right now. */
  const currentWidth = computed(() =>
    collapsed.value ? SIDEBAR_COLLAPSED_WIDTH : width.value,
  );

  /** Keeps the width inside the 200–320 px the design allows. */
  function clamp(next: number): number {
    if (!Number.isFinite(next)) return width.value;
    return Math.min(
      SIDEBAR_MAX_WIDTH,
      Math.max(SIDEBAR_MIN_WIDTH, Math.round(next)),
    );
  }

  function setWidth(next: number): void {
    width.value = clamp(next);
    write(WIDTH_STORAGE_KEY, String(width.value));
  }

  function setCollapsed(next: boolean): void {
    collapsed.value = next;
    write(COLLAPSED_STORAGE_KEY, String(collapsed.value));
  }

  function toggleCollapsed(): void {
    setCollapsed(!collapsed.value);
  }

  /** Reads the preference the browser kept. The shell calls it when it mounts. */
  function init(): void {
    const storedWidth = read(WIDTH_STORAGE_KEY);
    if (storedWidth !== null) {
      const parsed = Number(storedWidth);
      if (Number.isFinite(parsed)) width.value = clamp(parsed);
    }

    const storedCollapsed = read(COLLAPSED_STORAGE_KEY);
    if (storedCollapsed === "true") collapsed.value = true;
    else if (storedCollapsed === "false") collapsed.value = false;
  }

  function read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      // A blocked storage must not stop the shell from painting.
      return null;
    }
  }

  function write(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private mode: the preference lasts as long as the tab is open.
    }
  }

  return {
    width,
    collapsed,
    currentWidth,
    setWidth,
    setCollapsed,
    toggleCollapsed,
    init,
  };
});
