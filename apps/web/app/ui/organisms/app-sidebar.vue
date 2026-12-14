<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import type { Component } from "vue";
import { PhUser } from "~/shared/vendor/icons";
import SidebarNavItem from "~/ui/molecules/sidebar-nav-item.vue";
import { useAuthStore } from "~/stores/auth";
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useSidebarStore,
} from "~/stores/sidebar";

/**
 * The left sidebar (S14, DESIGN.md §4, docs/DESIGN.md §7).
 *
 * The column is 232 px wide on `sidebar` (no border: the space and the
 * background step separate it from the page), the groups carry a 12 px
 * `text-secondary` title and the account sits at the bottom.
 *
 * The user drags the right edge between 200 and 320 px, and `[` collapses the
 * column to 56 px of icons only. Both choices live in the browser, so they
 * survive a reload.
 */
interface SidebarNavItemData {
  label: string;
  to: string;
  icon: Component;
}

interface SidebarNavGroup {
  label: string;
  items: SidebarNavItemData[];
}

const props = defineProps<{ groups: SidebarNavGroup[] }>();

const route = useRoute();
const { t } = useI18n();
const auth = useAuthStore();
const sidebar = useSidebarStore();

// The shell restores the width and the collapsed state the browser kept.
sidebar.init();

const accountName = computed(() => auth.session?.name ?? t("shell.noSession"));
const accountEmail = computed(() => auth.session?.email ?? "");

/**
 * Below `md` the sidebar is a horizontal strip, so the collapse (a desktop
 * affordance) does not take the labels away there.
 */
const isDesktop = ref(true);
let desktopQuery: MediaQueryList | null = null;

function readViewport(): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  isDesktop.value = window.matchMedia("(min-width: 768px)").matches;
}

function onDesktopChange(event: MediaQueryListEvent): void {
  isDesktop.value = event.matches;
}

function watchViewport(): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  desktopQuery?.removeEventListener("change", onDesktopChange);
  desktopQuery = window.matchMedia("(min-width: 768px)");
  desktopQuery.addEventListener("change", onDesktopChange);
}

// The first paint already knows the viewport: the column does not flash its
// labels before the query answers.
readViewport();

const iconsOnly = computed(() => sidebar.collapsed && isDesktop.value);

/**
 * `[` collapses the column (docs/DESIGN.md §7).
 *
 * The shortcut never steals a keystroke: a field that is being typed into
 * keeps it.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "[" || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  const target = event.target as HTMLElement | null;
  if (target && typeof target.tagName === "string") {
    if (
      target.isContentEditable ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
    ) {
      return;
    }
  }

  event.preventDefault();
  sidebar.toggleCollapsed();
}

onMounted(() => {
  watchViewport();
  window.addEventListener("keydown", onKeydown);
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  desktopQuery?.removeEventListener("change", onDesktopChange);
});

/** The drag of the right edge: the width follows the pointer. */
const resizing = ref(false);
const dragOrigin = ref({ x: 0, width: 0 });

function onPointerDown(event: PointerEvent) {
  resizing.value = true;
  dragOrigin.value = { x: event.clientX, width: sidebar.width };
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
}

function onPointerMove(event: PointerEvent) {
  if (!resizing.value) return;
  sidebar.setWidth(dragOrigin.value.width + (event.clientX - dragOrigin.value.x));
}

function onPointerUp(event: PointerEvent) {
  if (!resizing.value) return;
  resizing.value = false;
  (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
}

/** The same resize with the keyboard: the handle is a focusable separator. */
function onResizeKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 16 : 8;

  if (event.key === "ArrowLeft") sidebar.setWidth(sidebar.width - step);
  else if (event.key === "ArrowRight") sidebar.setWidth(sidebar.width + step);
  else if (event.key === "Home") sidebar.setWidth(SIDEBAR_MIN_WIDTH);
  else if (event.key === "End") sidebar.setWidth(SIDEBAR_MAX_WIDTH);
  else return;

  event.preventDefault();
}
</script>

<template>
  <aside
    id="app-sidebar"
    data-testid="app-sidebar"
    class="relative flex w-full shrink-0 flex-col bg-sidebar md:w-[var(--sidebar-width)]"
    :style="{ '--sidebar-width': `${sidebar.currentWidth}px` }"
  >
    <div class="flex items-center gap-2 px-3 py-3">
      <span
        class="grid size-8 shrink-0 place-items-center rounded-md bg-fill text-sm font-bold text-text-primary"
        aria-hidden="true"
        >C</span
      >
      <span
        v-if="!iconsOnly"
        class="truncate text-sm font-semibold text-text-primary"
        >{{ t("app.name") }}</span
      >
    </div>

    <nav
      class="flex flex-1 gap-1 overflow-x-auto px-2 py-2 md:min-h-0 md:flex-col md:gap-4 md:overflow-x-visible md:overflow-y-auto md:px-2 md:py-3"
      :aria-label="t('shell.navLabel')"
      data-testid="sidebar-nav"
    >
      <div v-for="group in props.groups" :key="group.label" class="shrink-0">
        <h2
          v-if="!iconsOnly"
          class="hidden px-2 pb-1 text-xs font-medium text-text-secondary md:block"
        >
          {{ group.label }}
        </h2>
        <ul class="flex gap-1 md:flex-col">
          <li v-for="item in group.items" :key="item.to">
            <SidebarNavItem
              :to="item.to"
              :label="item.label"
              :icon="item.icon"
              :active="route.path === item.to"
              :collapsed="iconsOnly"
            />
          </li>
        </ul>
      </div>
    </nav>

    <div
      class="flex items-center gap-2 px-3 py-3"
      data-testid="sidebar-account"
    >
      <span
        class="grid size-8 shrink-0 place-items-center rounded-full bg-fill text-text-primary"
        aria-hidden="true"
      >
        <PhUser :size="16" />
      </span>
      <span v-if="!iconsOnly" class="min-w-0">
        <span class="block truncate text-sm font-medium text-text-primary">{{
          accountName
        }}</span>
        <span
          v-if="accountEmail"
          class="block truncate text-xs text-text-secondary"
          >{{ accountEmail }}</span
        >
      </span>
    </div>

    <!-- The edge that resizes the column. -->
    <div
      v-if="isDesktop && !iconsOnly"
      role="separator"
      aria-orientation="vertical"
      :aria-valuenow="sidebar.width"
      :aria-valuemin="SIDEBAR_MIN_WIDTH"
      :aria-valuemax="SIDEBAR_MAX_WIDTH"
      :aria-label="t('shell.sidebarResize')"
      tabindex="0"
      class="absolute inset-y-0 right-0 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-rule/60 focus-visible:bg-rule/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      data-testid="sidebar-resize"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @keydown="onResizeKeydown"
    >
      <!--
        The grip: the only thing that makes the handle findable at rest
        (WCAG 1.4.11). The hairline measures below 3:1 against the sidebar
        (1.9:1 in light, 1.1:1 in dark), so the indicator is painted with
        the secondary text of the product, which clears 3:1 in the seven
        palettes and the two themes.
      -->
      <span
        class="pointer-events-none absolute left-1/2 top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-secondary"
        aria-hidden="true"
        data-testid="sidebar-resize-grip"
      />
    </div>
  </aside>
</template>
