<script setup lang="ts">
/**
 * The row of the shared vocabulary (T9, S1).
 *
 * The five lists of the app were written by hand and each of them had its
 * own idea of a row: its own spacing, its own hover and, in the case of
 * the finance tables, its own grid of columns. This is the row: the
 * spacing, the hover and the focus are written once, here.
 *
 * The row does not decide what a record shows: the cells are the view's
 * business (the columns of a table of movements are not the columns of a
 * table of clients). It decides how a row behaves.
 */
defineProps<{
  /**
   * The Tailwind grid template of the row (e.g. `grid-cols-[6rem_1fr]`).
   * Without it the row is a flex row: the content on the left, the
   * actions on the right.
   */
  columns?: string | undefined;
  /** The row is the selected one. */
  selected?: boolean | undefined;
}>();
</script>

<template>
  <li
    class="px-4 py-2 transition-colors"
    :class="[
      columns
        ? `grid items-center gap-3 ${columns}`
        : 'flex items-center justify-between gap-3',
      // A selected row keeps its tint: the hover of the other rows would
      // paint over it (the variant of the focus wins over the plain
      // background).
      selected ? 'bg-selected' : 'hover:bg-zone focus-within:bg-zone',
    ]"
    data-testid="record-row"
  >
    <slot />
  </li>
</template>
