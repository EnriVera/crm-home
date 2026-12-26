<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { Component } from "vue";
import { routes } from "~/router/routes";
import { PhUser } from "~/shared/vendor/icons";
import AppLogomark from "~/ui/molecules/app-logomark.vue";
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
 *
 * Below `md` the column is not a column: it is a strip of sections that
 * scrolls sideways (S8) and the identity of the app moves to the bar of the
 * page, which is the only chrome that stays (S10).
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

/**
 * The one line that says who the user is (S9).
 *
 * The API names an account after the email when the person has not set a
 * name of their own. Printing that string as the name AND as the email
 * says the same thing twice, cut in half twice. When the name is not a
 * name, the email IS the identity: it is said once, and it is said whole
 * (the line wraps instead of cutting the address).
 */
const identity = computed(() => {
  const email = auth.session?.email?.trim() ?? "";
  const name = auth.session?.name?.trim() ?? "";
  if (!name) return email || t("shell.noSession");

  // The name the API invents is the local part of the email.
  const localPart = email.split("@")[0] ?? "";
  if (localPart && name.toLowerCase() === localPart.toLowerCase()) {
    return email;
  }

  return name;
});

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
 * The sections of the navigation (F13, F22).
 *
 * A route that only redirects is not a section of the product: it is the
 * same screen under another name. "/tasks-config" redirects to the
 * "Estados" tab of /config, so the navigation had two entries for one
 * place and nine entries for eight sections. The route table says which
 * route is a redirect, so the rule is not a list of paths that has to be
 * kept by hand.
 */
const REDIRECTED_PATHS = new Set(
  routes
    .filter((route) => route.redirect !== undefined)
    .map((route) => route.path),
);

/** The groups with the sections that are screens of the product. */
const visibleGroups = computed(() =>
  props.groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !REDIRECTED_PATHS.has(item.to)),
    }))
    .filter((group) => group.items.length > 0),
);

/**
 * The strip of sections on a phone (S8).
 *
 * There are eight sections and a phone has 390 px, so the strip scrolls. The
 * mask is what says that the strip continues: it fades the edge that has
 * more, and only that edge (a fade on both ends would hide the first
 * section for nothing).
 */
const navElement = ref<HTMLElement | null>(null);
const canScrollLeft = ref(false);
const canScrollRight = ref(false);

function updateEdges(): void {
  const element = navElement.value;
  if (!element) return;

  const lastScroll = element.scrollWidth - element.clientWidth;
  canScrollLeft.value = element.scrollLeft > 1;
  canScrollRight.value = element.scrollLeft < lastScroll - 1;
}

/**
 * The strip opens on the section the user is in: on /config it does not
 * start at "Dashboard" but at "Configuración".
 */
function revealActiveSection(): void {
  const element = navElement.value;
  if (!element) return;

  const active = element.querySelector<HTMLElement>('[aria-current="page"]');
  if (!active || typeof active.scrollIntoView !== "function") return;

  active.scrollIntoView({ inline: "start", block: "nearest" });
}

/** The fade of the edge that has more. */
const navStyle = computed(() => {
  if (isDesktop.value) return undefined;

  const stops: string[] = [];
  if (canScrollLeft.value) {
    stops.push("transparent 0px", "black 28px");
  } else {
    stops.push("black 0px");
  }
  if (canScrollRight.value) {
    stops.push("black calc(100% - 36px)", "transparent 100%");
  } else {
    stops.push("black 100%");
  }

  const gradient = `linear-gradient(to right, ${stops.join(", ")})`;
  return { maskImage: gradient, WebkitMaskImage: gradient };
});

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
  window.addEventListener("resize", updateEdges);
  updateEdges();
  revealActiveSection();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("resize", updateEdges);
  desktopQuery?.removeEventListener("change", onDesktopChange);
});

// The route changes: the strip moves to the section that is now the current
// one, so the user does not have to look for it.
watch(
  () => route.path,
  () => {
    updateEdges();
    revealActiveSection();
  },
);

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
    <!--
      The identity of the app. On a phone there is no column, so the bar of
      the page carries the brand instead (S10): the brand is said once.
    -->
    <div
      class="hidden items-center gap-2 px-3 py-3 md:flex"
      data-testid="sidebar-brand"
    >
      <AppLogomark :size="24" class="text-primary-text" />
      <span
        v-if="!iconsOnly"
        class="truncate text-sm font-semibold text-text-primary"
        >{{ t("app.name") }}</span
      >
    </div>

    <nav
      ref="navElement"
      class="flex flex-1 gap-1 overflow-x-auto px-2 py-2 max-md:snap-x max-md:snap-mandatory max-md:scroll-p-2 max-md:overscroll-x-contain md:min-h-0 md:flex-col md:gap-4 md:overflow-x-visible md:overflow-y-auto md:px-2 md:py-3"
      :style="navStyle"
      :aria-label="t('shell.navLabel')"
      data-testid="sidebar-nav"
      @scroll="updateEdges"
    >
      <!--
        The strip of sections on a phone: it scrolls sideways, it snaps to a
        whole section (a section is never left cut in the middle of its
        name) and the fade of the edge that has more says that it goes on
        (S8).
      -->
      <div
        v-for="group in visibleGroups"
        :key="group.label"
        class="shrink-0"
      >
        <h2
          v-if="!iconsOnly"
          class="hidden px-2 pb-1 text-xs font-medium text-text-secondary md:block"
        >
          {{ group.label }}
        </h2>
        <ul class="flex gap-1 md:flex-col">
          <li
            v-for="item in group.items"
            :key="item.to"
            class="max-md:snap-start"
          >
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
      <!--
        One identity, said once (S9). The line wraps instead of cutting the
        address: a truncated email is not an identity.
      -->
      <span
        v-if="!iconsOnly"
        class="min-w-0 text-sm font-medium break-words text-text-primary"
        :title="identity"
        data-testid="sidebar-identity"
        >{{ identity }}</span
      >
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
