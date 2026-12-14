<script setup lang="ts">
import { PhList, PhMoon, PhSun } from "~/shared/vendor/icons";
import { useSidebarStore } from "~/stores/sidebar";
import { useThemeStore } from "~/stores/theme";

/**
 * The page bar (DESIGN.md §4): 44 px, no border (the space and the
 * background step separate it from the content below).
 *
 * The bar says the name of the app and nothing else: the name of the page
 * is said by the page, right below it (S11). A breadcrumb that ends in the
 * title of the page says the same word twice in the same screen.
 *
 * The button on the left collapses the sidebar, which the `[` shortcut does
 * too. Its name is the action it does (WCAG 4.1.2), not the region it
 * lives in. On a phone there is no column to collapse, so the bar carries
 * the brand of the app instead (S10).
 */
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
    <!--
      The identity of the app on a phone. The column does not exist there, so
      the bar of the page is what carries the brand, and it carries it once.
    -->
    <div class="flex items-center gap-2 md:hidden" data-testid="topbar-brand">
      <span
        class="grid size-8 shrink-0 place-items-center rounded-md bg-fill text-sm font-bold text-text-primary"
        aria-hidden="true"
        >C</span
      >
      <span class="truncate text-sm font-semibold text-text-primary">{{
        t("app.name")
      }}</span>
    </div>

    <button
      type="button"
      class="hidden size-8 shrink-0 place-items-center rounded-md text-text-secondary transition-colors hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:grid"
      aria-controls="app-sidebar"
      :aria-expanded="!sidebar.collapsed"
      :aria-label="
        sidebar.collapsed ? t('shell.sidebarExpand') : t('shell.sidebarCollapse')
      "
      :title="
        sidebar.collapsed ? t('shell.sidebarExpand') : t('shell.sidebarCollapse')
      "
      data-testid="sidebar-toggle"
      @click="sidebar.toggleCollapsed()"
    >
      <PhList :size="16" />
    </button>

    <div class="ml-auto flex items-center gap-2">
      <!-- The drawn button is 32 px (the icon button of DESIGN.md §4) and
           the transparent layer around it is the touch target of 44 px
           (R-03): the bar is 44 px tall, so the target fills its height. -->
      <button
        type="button"
        class="relative grid size-8 place-items-center rounded-md text-text-secondary transition-colors hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:inset-[-6px] after:content-['']"
        :aria-label="theme.isDark ? t('shell.themeToLight') : t('shell.themeToDark')"
        data-testid="topbar-theme"
        @click="toggleTheme"
      >
        <component :is="theme.isDark ? PhSun : PhMoon" :size="16" />
      </button>
    </div>
  </header>
</template>
