<script setup lang="ts">
import { PhList, PhMoon, PhSun } from "~/shared/vendor/icons";
import { useSidebarStore } from "~/stores/sidebar";
import { useThemeStore } from "~/stores/theme";

/**
 * The page bar (DESIGN.md §4): 44 px, no border (the space and the
 * background step separate it from the content below).
 *
 * The button on the left collapses the sidebar, which the `[` shortcut does
 * too.
 */
defineProps<{ section: string }>();

const theme = useThemeStore();
const sidebar = useSidebarStore();
const { t } = useI18n();

function toggleTheme() {
  theme.setTheme(theme.isDark ? "light" : "dark");
}
</script>

<template>
  <header
    class="flex h-11 items-center gap-3 bg-background px-4 md:px-6"
    data-testid="app-topbar"
  >
    <button
      type="button"
      class="hidden size-8 shrink-0 place-items-center rounded-md text-text-secondary transition-colors hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:grid"
      aria-controls="app-sidebar"
      :aria-expanded="!sidebar.collapsed"
      :aria-label="t('shell.sidebar')"
      :title="t('shell.sidebar')"
      data-testid="sidebar-toggle"
      @click="sidebar.toggleCollapsed()"
    >
      <PhList :size="16" />
    </button>

    <p class="truncate text-sm text-text-secondary">
      <span class="font-medium text-text-primary">{{ t("app.name") }}</span>
      <span aria-hidden="true"> / </span>
      {{ section }}
    </p>

    <div class="ml-auto flex items-center gap-2">
      <button
        type="button"
        class="grid size-8 place-items-center rounded-md text-text-secondary transition-colors hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :aria-label="theme.isDark ? t('shell.themeToLight') : t('shell.themeToDark')"
        data-testid="topbar-theme"
        @click="toggleTheme"
      >
        <component :is="theme.isDark ? PhSun : PhMoon" :size="16" />
      </button>
    </div>
  </header>
</template>
