<script setup lang="ts">
import { computed } from "vue";
import type { Component } from "vue";
import {
  PhArrowsLeftRight,
  PhCheckSquare,
  PhClock,
  PhGear,
  PhSlidersHorizontal,
  PhSquaresFour,
  PhTrendDown,
  PhTrendUp,
  PhUsers,
} from "~/shared/vendor/icons";
import AppSidebar from "~/ui/organisms/app-sidebar.vue";
import AppTopbar from "~/ui/organisms/app-topbar.vue";
import CommandPalette from "~/ui/molecules/command-palette.vue";
import ShortcutsSheet from "~/ui/molecules/shortcuts-sheet.vue";

const { t } = useI18n();

interface NavItem {
  label: string;
  to: string;
  icon: Component;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

// A computed and not a fixed array: the labels are translated and have
// to follow the locale when it changes.
const navGroups = computed<NavGroup[]>(() => [
  {
    label: t('nav.general'),
    items: [
      { label: t('nav.dashboard'), to: '/dashboard', icon: PhSquaresFour },
      { label: t('nav.tasks'), to: '/tasks', icon: PhCheckSquare },
      { label: t('nav.time'), to: '/time', icon: PhClock },
      { label: t('nav.clients'), to: '/clients', icon: PhUsers },
    ],
  },
  {
    label: t('nav.finance'),
    items: [
      { label: t('nav.incomes'), to: '/incomes', icon: PhTrendUp },
      { label: t('nav.expenses'), to: '/expenses', icon: PhTrendDown },
      { label: t('nav.transfers'), to: '/transfers', icon: PhArrowsLeftRight },
    ],
  },
  {
    label: t('nav.system'),
    items: [
      { label: t('nav.tasksConfig'), to: '/tasks-config', icon: PhSlidersHorizontal },
      { label: t('nav.config'), to: '/config', icon: PhGear },
    ],
  },
])
</script>

<template>
  <!--
    The shell of the app.

    On a phone the bar of the page comes first (it is the only chrome that
    stays) and the strip of sections follows it (S8). On the desktop the
    column of sections is on the left and the bar and the page share the
    column on the right.

    The order of the markup is the order of the reading: the bar, the
    navigation and then the page. The desktop places the navigation in the
    column on the left with the grid, and the phone keeps the order of the
    markup, so the focus follows what the eye sees.
  -->
  <div
    class="min-h-screen bg-background text-text-primary max-md:flex max-md:flex-col md:grid md:grid-cols-[auto_1fr] md:grid-rows-[auto_1fr]"
  >
    <AppTopbar class="md:col-start-2 md:row-start-1" />
    <AppSidebar
      :groups="navGroups"
      class="md:col-start-1 md:row-start-1 md:row-span-2"
    />
    <main
      class="flex-1 px-4 py-6 md:col-start-2 md:row-start-2 md:px-8 md:py-8"
    >
      <RouterView />
    </main>

    <!--
      The global keyboard layer (T7, F3): `?` opens the sheet of the
      shortcuts the registry holds.
    -->
    <ShortcutsSheet />

    <!--
      The palette of commands (T8, S2, D4): the primary action surface. It
      registers its shortcuts in the same keymap as the sheet above, so the
      sheet of `?` documents them too.
    -->
    <CommandPalette />
  </div>
</template>
