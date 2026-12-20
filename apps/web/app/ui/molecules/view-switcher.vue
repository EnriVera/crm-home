<script setup lang="ts">
import type { Component } from "vue";

/**
 * The switcher of the views (T9, S1): grilla or lista.
 *
 * It was the segmented control of `base-view.vue`, written by hand with a
 * pill radius and no focus ring: a keyboard user could not see where the
 * switcher was. Now it is a component with the radius of the vocabulary
 * and the ring of the repo.
 */
withDefaults(
  defineProps<{
    /** The views it offers, in the order they are drawn. */
    options: { id: string; label: string; icon: Component }[];
    /** The id of the view that is on. */
    active: string;
    /** The accessible name of the group. */
    label: string;
    /** The prefix of the test ids of its buttons. */
    testIdPrefix?: string | undefined;
  }>(),
  { testIdPrefix: "baseview" },
);

const emit = defineEmits<{
  select: [id: string];
}>();
</script>

<template>
  <div
    class="flex gap-1 rounded-md bg-zone p-1"
    role="group"
    :aria-label="label"
    data-testid="view-switcher"
  >
    <button
      v-for="option in options"
      :key="option.id"
      type="button"
      class="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      :class="
        option.id === active
          ? 'bg-surface font-medium text-primary-text'
          : 'text-text-secondary hover:text-text-primary'
      "
      :aria-pressed="option.id === active"
      :data-testid="`${testIdPrefix}-${option.id}`"
      @click="emit('select', option.id)"
    >
      <component :is="option.icon" :size="16" weight="regular" />
      <span class="hidden sm:inline">{{ option.label }}</span>
    </button>
  </div>
</template>
