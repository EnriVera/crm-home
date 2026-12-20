<script setup lang="ts">
/**
 * The brand mark of the app (T17, S1).
 *
 * A solid tile with a bold open chevron knocked out: no thin strokes and no
 * interior detail, so it survives at 16 px. It paints with `currentColor`:
 * the colour comes from the semantic token utilities of the caller, never a
 * hard-coded hex.
 */
const props = withDefaults(
  defineProps<{
    /** Edge of the square mark, in px. */
    size?: number | string;
    /** Decorative when it sits next to the product name. */
    decorative?: boolean;
    /** Accessible name when the mark stands alone. */
    label?: string;
  }>(),
  {
    size: 24,
    decorative: true,
    label: "CRM-HOME",
  },
);
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
    :aria-hidden="props.decorative ? 'true' : undefined"
    :role="props.decorative ? undefined : 'img'"
    :aria-label="props.decorative ? undefined : props.label"
    focusable="false"
    class="shrink-0"
    data-testid="app-logomark"
  >
    <path
      fill-rule="evenodd"
      clip-rule="evenodd"
      fill="currentColor"
      d="M8 2h8a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6ZM12 5.5l7 7-3 3-4-4-4 4-3-3Z"
    />
  </svg>
</template>
