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

const route = useRoute();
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
      { label: t('nav.schedules'), to: '/schedules', icon: PhClock },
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

// Exact match keeps a single item active, /tasks must not light up /tasks-config.
const currentSection = computed(
  () =>
    navGroups.value
      .flatMap((group) => group.items)
      .find((item) => item.to === route.path)?.label ?? t('app.name'),
)
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background text-text-primary md:flex-row">
    <AppSidebar :groups="navGroups" />
    <div class="flex min-w-0 flex-1 flex-col">
      <AppTopbar :section="currentSection" />
      <main class="flex-1 px-4 py-6 md:px-8 md:py-8">
        <RouterView />
      </main>
    </div>
  </div>
</template>
