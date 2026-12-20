<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from "vue";
import { PhList, PhSquaresFour } from "~/shared/vendor/icons";
import SearchInput from "~/ui/molecules/search-input.vue";
import ViewSwitcher from "~/ui/molecules/view-switcher.vue";

/**
 * BaseView (PRD-v2 §9, PRD-v4 §10.1): grid/list views, view switcher and
 * search filter. Each instance persists its view + search in localStorage
 * under its own key (anti-collision) — the default id comes from `useId()`.
 *
 * The records themselves are the parent's job: this organism renders the
 * toolbar and delegates the items to the `grid` / `list` slots, so every
 * module keeps its own card design.
 *
 * The toolbar is made of the shared molecules (T9, S1): `search-input.vue`
 * and `view-switcher.vue`. The focus ring of those controls is the one of the repo: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`.
 */
const props = withDefaults(
  defineProps<{
    /** localStorage key suffix. Default: a unique id per instance. */
    id?: string | undefined;
    /** Which views the switcher offers. Single view → no switcher. */
    views?: ("grid" | "list")[] | undefined;
    searchPlaceholder: string;
    /** Live search term (persisted per instance). */
    search?: string | undefined;
    /** Loading state: shows a skeleton grid instead of the slots. */
    loading?: boolean | undefined;
    /**
     * Controlled view: when set, the parent owns the active view (and the
     * internal switcher + persistence stay off). Used by screens whose
     * switcher has more options than grid/list (e.g. /tasks adds kanban).
     */
    view?: "grid" | "list" | undefined;
    /** Hides the search input when the page renders its own. */
    searchable?: boolean | undefined;
    /** Hides the whole toolbar (the page renders its own). */
    toolbar?: boolean | undefined;
  }>(),
  {
    id: undefined,
    views: () => ["grid", "list"],
    search: "",
    loading: false,
    view: undefined,
    searchable: true,
    toolbar: true,
  },
);

const emit = defineEmits<{
  "update:search": [value: string];
  "update:view": [value: "grid" | "list"];
}>();

const instanceId = props.id ?? useId();
const storageKey = `baseview:${instanceId}`;

type ViewMode = "grid" | "list";

/** The persisted view, validated against what this instance offers. */
const internalView = ref<ViewMode>("grid");

const isControlled = computed(() => props.view !== undefined);
const activeView = computed<ViewMode>(() => props.view ?? internalView.value);

const searchModel = ref(props.search);

watch(searchModel, (value) => {
  emit("update:search", value);
  persist({ view: activeView.value, search: value });
});

function persist(state: { view: ViewMode; search: string }) {
  if (isControlled.value) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Storage can be unavailable (private mode); the view still works.
  }
}

onMounted(() => {
  if (isControlled.value) return;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    const saved = JSON.parse(raw) as { view?: string; search?: string };
    if (
      typeof saved.view === "string" &&
      (props.views as string[]).includes(saved.view)
    ) {
      internalView.value = saved.view as ViewMode;
    }
    if (typeof saved.search === "string") {
      searchModel.value = saved.search;
      emit("update:search", saved.search);
    }
  } catch {
    // Corrupted entry: start fresh.
  }
});

function selectView(next: ViewMode) {
  if (isControlled.value) {
    emit("update:view", next);
    return;
  }
  internalView.value = next;
  persist({ view: next, search: searchModel.value });
}

const { t } = useI18n();

const VIEW_META: { id: ViewMode; labelKey: string; icon: typeof PhList }[] = [
  { id: "grid", labelKey: "baseview.grid", icon: PhSquaresFour },
  { id: "list", labelKey: "baseview.list", icon: PhList },
];

/** The options of the switcher, with the label of the current locale. */
const viewOptions = computed(() =>
  VIEW_META.filter((entry) => (props.views as string[]).includes(entry.id)).map(
    (entry) => ({ id: entry.id, label: t(entry.labelKey), icon: entry.icon }),
  ),
);

/**
 * The switcher offers the views of the instance; anything else is not a
 * view of this screen and is ignored.
 */
function onSelectView(id: string) {
  if (id === "grid" || id === "list") selectView(id);
}
</script>

<template>
  <div>
    <!-- Toolbar: the shared search field + the segmented view switcher. -->
    <div v-if="toolbar" class="flex flex-wrap items-center justify-between gap-3">
      <SearchInput
        v-if="searchable"
        v-model="searchModel"
        :placeholder="searchPlaceholder"
        :label="searchPlaceholder"
      />
      <slot v-else name="toolbar-start" />

      <ViewSwitcher
        v-if="views.length > 1 && !isControlled"
        :options="viewOptions"
        :active="activeView"
        :label="t('baseview.switcher')"
        @select="onSelectView"
      />
      <slot v-if="isControlled" name="toolbar-end" />
    </div>

    <!-- Loading: skeleton in the shape of the grid (PRD-v4 §11.5 #9). -->
    <div
      v-if="loading"
      class="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      data-testid="baseview-loading"
      aria-hidden="true"
    >
      <div
        v-for="n in 4"
        :key="n"
        class="h-24 animate-pulse rounded-[var(--radius)] bg-zone"
      />
    </div>

    <div v-else class="mt-5">
      <div v-if="activeView === 'grid'" data-testid="baseview-grid-view">
        <slot name="grid" />
      </div>
      <div v-else data-testid="baseview-list-view">
        <slot name="list" />
      </div>
      <slot name="empty" />
    </div>
  </div>
</template>
