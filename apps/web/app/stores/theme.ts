import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  DEFAULT_PALETTE,
  isPaletteId,
  type PaletteId,
} from "~/domain/theme/palettes";

export type ThemePreference = "light" | "dark" | "system";

const STORAGE_KEY = "user_theme";
const PALETTE_STORAGE_KEY = "user_palette";

export const useThemeStore = defineStore("theme", () => {
  const theme = ref<ThemePreference>("system");
  const palette = ref<PaletteId>(DEFAULT_PALETTE);
  const prefersDark = ref(false);
  /**
   * Whether the current screen is a public one (login, OTP, legal). Public
   * pages follow `prefers-color-scheme` and the Neutro palette, whatever the
   * visitor picked inside the app (DESIGN.md §5).
   */
  const publicPage = ref(false);

  const isDark = computed(
    () =>
      (publicPage.value
        ? prefersDark.value
        : theme.value === "dark" ||
          (theme.value === "system" && prefersDark.value)),
  );

  /** The palette that is applied right now (public pages are always Neutro). */
  const activePalette = computed(() =>
    publicPage.value ? DEFAULT_PALETTE : palette.value,
  );

  function applyTheme() {
    document.documentElement.classList.toggle("dark", isDark.value);
  }

  function applyPalette() {
    document.documentElement.setAttribute("data-palette", activePalette.value);
  }

  function apply() {
    applyTheme();
    applyPalette();
  }

  /**
   * The media query that carries the preference of the system.
   *
   * It is kept to be able to stop listening to it: the store lives as long
   * as the app, but the query is created again on every `init()`.
   */
  let prefersDarkQuery: MediaQueryList | null = null;

  /**
   * Follows the system theme while it changes.
   *
   * The "Sistema" option is a live contract, not a snapshot: when the
   * operating system switches to dark, the app switches with it (DESIGN.md §5).
   */
  function onPrefersDarkChange(event: MediaQueryListEvent): void {
    prefersDark.value = event.matches;
    apply();
  }

  function watchPrefersDark(): void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    prefersDarkQuery?.removeEventListener("change", onPrefersDarkChange);
    prefersDarkQuery = window.matchMedia("(prefers-color-scheme: dark)");
    prefersDarkQuery.addEventListener("change", onPrefersDarkChange);
  }

  function setTheme(next: ThemePreference) {
    theme.value = next;
    localStorage.setItem(STORAGE_KEY, next);
    apply();
  }

  function setPalette(next: PaletteId) {
    palette.value = next;
    localStorage.setItem(PALETTE_STORAGE_KEY, next);
    apply();
  }

  /** Moves between the public pages and the app without losing the choices. */
  function setPublicPage(next: boolean) {
    publicPage.value = next;
    apply();
  }

  function init(options?: { publicPage?: boolean }) {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      theme.value = stored;
    }
    const storedPalette = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isPaletteId(storedPalette)) {
      palette.value = storedPalette;
    }
    watchPrefersDark();
    prefersDark.value = prefersDarkQuery?.matches ?? false;
    if (options?.publicPage !== undefined) {
      publicPage.value = options.publicPage;
    }
    apply();
  }

  return {
    theme,
    palette,
    prefersDark,
    isDark,
    activePalette,
    applyTheme,
    applyPalette,
    setTheme,
    setPalette,
    setPublicPage,
    init,
  };
});
