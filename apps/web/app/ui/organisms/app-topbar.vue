<script setup lang="ts">
import { computed, onMounted, watch } from "vue";
import { screenLabelKey } from "~/composables/screen-label";
import { formatDuration } from "~/domain/time/entities";
import { useTimer } from "~/shared/composables/use-timer";
import { PhList, PhMoon, PhSun } from "~/shared/vendor/icons";
import AppLogomark from "~/ui/molecules/app-logomark.vue";
import { useSidebarStore } from "~/stores/sidebar";
import { useThemeStore } from "~/stores/theme";

/**
 * The page bar (DESIGN.md §4, T8 F1/F2/F16): 44 px, no border (the space
 * and the background step separate it from the content below).
 *
 * The bar says WHERE you are and WHAT is running. The screen comes from the
 * route, through the label key the route table already implies: a view that
 * set its own title by hand would be a second source of truth for a name
 * the router owns. The timer comes from `useTimer`, the same composable the
 * timer bar reads, and its clock from the domain, so the pill carries no
 * second timer and no second format.
 *
 * The button on the left collapses the sidebar, which the `[` shortcut does
 * too. Its name is the action it does (WCAG 4.1.2), not the region it
 * lives in. On a phone there is no column to collapse, so the bar carries
 * the brand of the app instead (S10).
 */
const theme = useThemeStore();
const sidebar = useSidebarStore();
const { t } = useI18n();
const route = useRoute();

/** The screen of the bar: the label of the route, or nothing. */
const title = computed(() => {
  const name = route?.name;
  if (typeof name !== "string") return "";
  const key = screenLabelKey(name);
  const label = t(key);
  // A missing message returns the key itself: a raw key is not a name.
  return label === key ? "" : label;
});

/**
 * The timer of the shell.
 *
 * The pill mirrors the server state: it reads it when the bar mounts and
 * again whenever the route changes, because a run can be started from a
 * screen the bar is not re-mounted on (the drawer of a task closes into a
 * new URL, /time keeps its own bar on screen).
 */
const { run, elapsedSeconds, sync } = useTimer();

onMounted(() => {
  void sync();
});

watch(
  () => route?.fullPath,
  () => {
    void sync();
  },
);

/** The clock of the pill: the format of the domain, not a second one. */
const clock = computed(() => formatDuration(elapsedSeconds.value, true));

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
      <AppLogomark :size="24" class="text-primary-text" />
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

    <!--
      The identity of the page (T8, F1). It is a paragraph and not a heading:
      the page below owns the `h1` of the screen, and two headings that say
      the same word in one screen is noise.
    -->
    <p
      v-if="title"
      class="min-w-0 truncate text-sm font-semibold text-text-primary"
      data-testid="topbar-title"
    >
      {{ title }}
    </p>

    <div class="ml-auto flex items-center gap-2">
      <!--
        The timer that is running (T8, F16). It is information, not a
        control: stopping a run is the job of the timer bar, and a second
        stop button here would be a second owner of one action. The state is
        not a live region on purpose: the clock ticks every second and a
        live region would read it out loud every second.
      -->
      <div
        v-if="run"
        class="flex min-w-0 items-center gap-2 rounded-full border border-rule bg-surface px-2.5 py-1 text-xs"
        data-testid="topbar-timer"
        data-state="running"
      >
        <span
          class="size-2 shrink-0 rounded-full bg-primary"
          aria-hidden="true"
        />
        <span class="sr-only">{{ t("time.stats.runningNow") }}</span>
        <span class="max-w-40 truncate text-text-primary">{{ run.title }}</span>
        <span
          class="shrink-0 font-medium tabular-nums text-primary-text"
          data-testid="topbar-timer-clock"
        >
          {{ clock }}
        </span>
      </div>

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
