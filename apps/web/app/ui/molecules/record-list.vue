<script setup lang="ts">
/**
 * The list of the shared vocabulary (T9, S1).
 *
 * The frame of a table of records: the border, the surface and the
 * hairline between the rows. Every list of the app drew its own frame
 * (some with a `ul` that carried the border, some with a `div` around
 * it), so the lists did not even look like each other.
 *
 * The header of the columns is the one thing the view fills: the titles
 * and their alignment belong to each list. The container of the header
 * (the grid, the rule under it, the small caps) belongs here.
 */
defineProps<{
  /**
   * The Tailwind grid template of the header (e.g. `grid-cols-[6rem_1fr]`).
   * It is the same template the rows use, so the titles fall over their
   * column.
   */
  columns?: string | undefined;
}>();
</script>

<template>
  <div
    class="overflow-hidden rounded-[var(--radius)] border border-rule bg-surface"
    data-testid="record-list"
  >
    <div
      v-if="$slots.header"
      class="grid items-center gap-3 border-b border-rule px-4 py-2 text-xs font-medium uppercase tracking-wide text-text-secondary"
      :class="columns"
      data-testid="record-list-header"
    >
      <slot name="header" />
    </div>
    <ul class="divide-y divide-rule">
      <slot />
    </ul>
  </div>
</template>
