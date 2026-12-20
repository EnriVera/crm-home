<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import type { Component } from "vue";
import {
  THEME_PREFERENCES,
  type ThemePreference,
} from "~/domain/config/entities";
import type { PaletteMode } from "~/domain/theme/palette-colors";
import {
  PALETTE_IDS,
  PALETTE_LABEL_KEYS,
  type PaletteId,
} from "~/domain/theme/palettes";
import PaletteSwatch from "~/ui/molecules/palette-swatch.vue";
import { PhCheck, PhMonitor, PhMoon, PhSun } from "~/shared/vendor/icons";

/**
 * The Apariencia section of Ajustes (DESIGN.md §5).
 *
 * The theme (Claro / Oscuro / Sistema) and the seven palettes are saved the
 * moment they are picked: the view applies them and the store persists
 * them under `user_theme` and `user_palette` (the anti-FOUC script reads the
 * same keys, so the next paint starts with the choice already made).
 *
 * The section does not write anything itself: it emits the choice and the
 * view applies it with the theme store. That keeps one frontier for the
 * theme (the store) and one for the copy (the translator).
 */
const props = defineProps<{
  /** The theme that is applied right now. */
  theme: ThemePreference;
  /** The palette that is applied right now. */
  palette: PaletteId;
  /** Whether the app is painting in dark mode. */
  dark: boolean;
}>();

const emit = defineEmits<{
  /** The visitor picked a theme. */
  "theme-change": [theme: ThemePreference];
  /** The visitor picked a palette. */
  "palette-change": [palette: PaletteId];
}>();

const { t } = useI18n();

/** The theme the previews are painted in: the one that is on screen. */
const mode = computed<PaletteMode>(() => (props.dark ? "dark" : "light"));

const themeIcons: Record<ThemePreference, Component> = {
  light: PhSun,
  dark: PhMoon,
  system: PhMonitor,
};

const themeLabels: Record<ThemePreference, string> = {
  light: "config.theme.light",
  dark: "config.theme.dark",
  system: "config.theme.system",
};

/**
 * The inline confirmation of the save.
 *
 * It stays for a few seconds and then goes away on its own: the change is
 * already applied and persisted, the message only tells that it happened
 * (DESIGN.md §5).
 */
const saved = ref(false);
let savedTimer: ReturnType<typeof setTimeout> | undefined;

function announceSave(): void {
  saved.value = true;
  if (savedTimer) clearTimeout(savedTimer);
  savedTimer = setTimeout(() => {
    saved.value = false;
  }, 2500);
}

onBeforeUnmount(() => {
  if (savedTimer) clearTimeout(savedTimer);
});

function pickTheme(next: ThemePreference): void {
  emit("theme-change", next);
  announceSave();
}

function pickPalette(next: PaletteId): void {
  emit("palette-change", next);
  announceSave();
}

/**
 * The ARIA radio group pattern (R-32): the group is one tab stop and the
 * arrows move the selection inside it.
 *
 * The radio that is chosen is the one that is focused, so the keyboard
 * never walks the group one radio at a time.
 */
function onRadioKeydown(event: KeyboardEvent) {
  const group = event.currentTarget as HTMLElement;
  const radios = Array.from(
    group.querySelectorAll<HTMLElement>('[role="radio"]'),
  );
  const current = radios.indexOf(event.target as HTMLElement);
  if (current === -1) return;

  const last = radios.length - 1;
  let next: number;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = current === last ? 0 : current + 1;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = current === 0 ? last : current - 1;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = last;
      break;
    default:
      return;
  }

  event.preventDefault();
  radios[next]?.focus();
  radios[next]?.click();
}
</script>

<template>
  <article
    class="rounded-[var(--radius-lg)] bg-surface p-6 shadow-[var(--shadow-sm)]"
    data-testid="config-appearance"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("config.appearance.title") }}
        </h2>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("config.appearance.subtitle") }}
        </p>
      </div>
      <p
        v-if="saved"
        class="shrink-0 text-xs font-medium text-primary-text"
        role="status"
        aria-live="polite"
        data-testid="appearance-saved"
      >
        {{ t("config.appearance.saved") }}
      </p>
    </div>

    <!-- The theme: three options, the one applied is the marked one. -->
    <div class="mt-5">
      <p class="text-sm font-medium text-text-primary" id="appearance-theme-label">
        {{ t("config.appearance.themeLabel") }}
      </p>
      <div
        class="mt-2 grid grid-cols-3 gap-2"
        role="radiogroup"
        aria-labelledby="appearance-theme-label"
        @keydown="onRadioKeydown"
      >
        <button
          v-for="option in THEME_PREFERENCES"
          :key="option"
          type="button"
          role="radio"
          :aria-checked="theme === option"
          :tabindex="theme === option ? 0 : -1"
          class="flex items-center justify-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :class="
            theme === option
              ? 'bg-selected font-medium text-text-primary'
              : 'text-text-secondary hover:bg-hover hover:text-text-primary'
          "
          :data-testid="`config-theme-${option}`"
          @click="pickTheme(option)"
        >
          <component
            :is="themeIcons[option]"
            :size="16"
            aria-hidden="true"
          />
          <span>{{ t(themeLabels[option]) }}</span>
          <PhCheck
            v-if="theme === option"
            :size="14"
            aria-hidden="true"
            class="text-primary-text"
          />
        </button>
      </div>
    </div>

    <!-- The palettes: each one shows its own colours, not a name. -->
    <div class="mt-6">
      <p class="text-sm font-medium text-text-primary" id="appearance-palette-label">
        {{ t("config.appearance.paletteLabel") }}
      </p>
      <div
        class="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7"
        role="radiogroup"
        aria-labelledby="appearance-palette-label"
        @keydown="onRadioKeydown"
      >
        <PaletteSwatch
          v-for="id in PALETTE_IDS"
          :key="id"
          :palette="id"
          :label="t(PALETTE_LABEL_KEYS[id])"
          :mode="mode"
          :selected="palette === id"
          :tabindex="palette === id ? 0 : -1"
          @select="pickPalette"
        />
      </div>
    </div>
  </article>
</template>
