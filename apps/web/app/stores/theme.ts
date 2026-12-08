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
    prefersDark.value = window.matchMedia(
      "(prefers-color-scheme: dark)",
    ).matches;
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
