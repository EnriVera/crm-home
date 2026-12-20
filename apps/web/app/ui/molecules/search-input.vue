<script setup lang="ts">
import { PhMagnifyingGlass } from "~/shared/vendor/icons";

/**
 * The search field of the list screens (T9, S1).
 *
 * It was the markup of `base-view.vue`, repeated nowhere but copied by
 * hand into every screen that needed a filter. Now the field is a
 * component: the icon, the name the reader hears and the ring the
 * keyboard sees are written once.
 *
 * The ring is the pattern of the repo (F43): a keyboard user has to see
 * where the caret is, and a field that switches its ring off paints nothing.
 */
defineProps<{
  /** The text of the field. */
  modelValue?: string | undefined;
  /** The text the field shows when it is empty. */
  placeholder: string;
  /** The accessible name of the field (what the reader hears). */
  label: string;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();
</script>

<template>
  <label class="relative block w-full max-w-sm">
    <span class="sr-only">{{ label }}</span>
    <PhMagnifyingGlass
      :size="16"
      class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
    />
    <input
      :value="modelValue"
      type="search"
      :placeholder="placeholder"
      class="h-8 w-full rounded-md border border-rule bg-surface pl-9 pr-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      @input="
        emit('update:modelValue', ($event.target as HTMLInputElement).value)
      "
    />
  </label>
</template>
