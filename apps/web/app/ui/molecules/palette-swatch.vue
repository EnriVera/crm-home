<script setup lang="ts">
import { computed } from "vue";
import {
  palettePreview,
  type PaletteMode,
} from "~/domain/theme/palette-colors";
import type { PaletteId } from "~/domain/theme/palettes";

/**
 * The swatch of one palette (DESIGN.md §2.3, §5).
 *
 * The swatch is not a radio with a name on it: it paints the palette as it
 * looks, its background, its surface, its selected state, its two texts
 * and its accent, so the choice is made on the colours and not on a word.
 * The preview is painted with the colours of the palette in the theme that
 * is on screen (light or dark), read from the table that mirrors
 * `tokens.css` (`app/domain/theme/palette-colors.ts`).
 *
 * The colours travel as CSS variables of the tile, so the markup paints
 * them with `var(--…)` and the same variables of the app keep working
 * around it.
 */
const props = withDefaults(
  defineProps<{
    /** The palette this swatch previews. */
    palette: PaletteId;
    /** The name of the palette, already translated. */
    label: string;
    /** The theme the preview is painted in. */
    mode: PaletteMode;
    /** Whether this palette is the one applied right now. */
    selected: boolean;
    /** The tab stop of the swatch: the radio group has one (R-32). */
    tabindex?: number | undefined;
  }>(),
  { tabindex: 0 },
);

const emit = defineEmits<{
  /** The visitor picked this palette. */
  select: [palette: PaletteId];
}>();

const previewStyle = computed(() => {
  const colors = palettePreview(props.palette, props.mode);
  return {
    // The tile paints itself with the palette it previews.
    backgroundColor: "var(--background)",
    "--background": colors.background,
    "--surface": colors.surface,
    "--selected": colors.selected,
    "--text-primary": colors.textPrimary,
    "--text-secondary": colors.textSecondary,
    "--primary": colors.primary,
  } as Record<string, string>;
});
</script>

<template>
  <button
    type="button"
    role="radio"
    :aria-checked="selected"
    :tabindex="props.tabindex"
    class="group flex flex-col gap-2 rounded-[var(--radius-lg)] text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    :data-testid="`config-palette-${palette}`"
    @click="emit('select', palette)"
  >
    <span
      class="relative block h-14 w-full overflow-hidden rounded-[var(--radius-lg)] border transition-shadow duration-150"
      :class="
        selected
          ? 'border-primary shadow-[var(--shadow-md)]'
          : 'border-rule group-hover:shadow-[var(--shadow-sm)]'
      "
      :style="previewStyle"
      :data-testid="`config-palette-preview-${palette}`"
      aria-hidden="true"
    >
      <!-- A card of the palette: the surface with a title and a caption. -->
      <span
        class="absolute inset-x-2 top-2 h-8 rounded-[var(--radius-sm)]"
        :style="{ backgroundColor: 'var(--surface)' }"
      />
      <span
        class="absolute left-3 top-4 h-1.5 w-9 rounded-full"
        :style="{ backgroundColor: 'var(--text-primary)' }"
      />
      <span
        class="absolute left-3 top-6.5 h-1.5 w-5 rounded-full"
        :style="{ backgroundColor: 'var(--text-secondary)' }"
      />
      <!-- The selected state and the accent of the palette. -->
      <span
        class="absolute bottom-2 left-2 h-2.5 w-8 rounded-[var(--radius-sm)]"
        :style="{ backgroundColor: 'var(--selected)' }"
      />
      <span
        class="absolute bottom-2 right-2 size-3 rounded-full"
        :style="{ backgroundColor: 'var(--primary)' }"
      />
    </span>
    <span
      class="flex items-center gap-1.5 px-0.5 text-xs"
      :class="selected ? 'font-medium text-text-primary' : 'text-text-secondary'"
    >
      {{ label }}
      <span
        v-if="selected"
        class="size-1.5 rounded-full bg-primary"
        aria-hidden="true"
      />
    </span>
  </button>
</template>
