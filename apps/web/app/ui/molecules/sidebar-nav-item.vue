<script setup lang="ts">
import type { Component } from "vue";

/**
 * One item of the sidebar (DESIGN.md §4, docs/DESIGN.md §7).
 *
 * 32 px of height, 8 px of radius, the icon at 18 px and the label at 14 px.
 * The active item is the `selected` background with `primary-text` (never a
 * green background, DESIGN.md §1) and it says so with `aria-current="page"`.
 *
 * Collapsed, the item is the icon alone: Keyline draws it with
 * `aria-hidden="true"`, so the link carries the name (`aria-label`) of the
 * item it stands for.
 *
 * Below `md` the sidebar is a horizontal strip, so the item carries a
 * transparent layer that hangs 6 px above and below it: the drawn item
 * keeps the 32 px of DESIGN.md §4 and the touch target reaches 44 px
 * (R-03). On the desktop the items are a column with a 4 px gap, and there
 * the layer would steal the clicks of the neighbour.
 */
withDefaults(
  defineProps<{
    to: string;
    label: string;
    icon: Component;
    active?: boolean | undefined;
    collapsed?: boolean | undefined;
  }>(),
  { active: false, collapsed: false },
);
</script>

<template>
  <NuxtLink
    :to="to"
    class="relative flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:after:absolute max-md:after:inset-y-[-6px] max-md:after:left-0 max-md:after:right-0 max-md:after:content-['']"
    :class="[
      active
        ? 'bg-selected font-medium text-primary-text'
        : 'text-text-primary hover:bg-hover',
      collapsed ? 'justify-center px-0' : '',
    ]"
    :aria-current="active ? 'page' : undefined"
    :aria-label="collapsed ? label : undefined"
    :title="collapsed ? label : undefined"
    :data-testid="`sidebar-nav-${to}`"
  >
    <component :is="icon" :size="18" class="shrink-0" />
    <span v-if="!collapsed" class="truncate">{{ label }}</span>
  </NuxtLink>
</template>
