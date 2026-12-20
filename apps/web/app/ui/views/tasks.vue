<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  dueBucket,
  filterTasks,
  isDueWithinDays,
  tasksByColumn,
  type Task,
} from "~/domain/task/entities";
import { useTasks } from "~/shared/composables/use-tasks";
import { useRouteSearch } from "~/shared/composables/use-route-search";
import { useTimer } from "~/shared/composables/use-timer";
import type { SearchParams } from "~/router/search-schemas";
import BaseView from "~/ui/organisms/base-view.vue";
import KanbanBoard from "~/ui/organisms/kanban-board.vue";
import TaskDrawer from "~/ui/organisms/task-drawer.vue";
import TaskCard from "~/ui/molecules/task-card.vue";
import { useKeymap } from "~/composables/use-keymap";
import { useToast } from "~/composables/use-toast";
import { useAnnouncer } from "~/shared/composables/use-announcer";
import {
  PhKanban,
  PhList,
  PhMagnifyingGlass,
  PhPlus,
  PhSlidersHorizontal,
  PhSquaresFour,
} from "~/shared/vendor/icons";

const { t } = useI18n();
const { params, set } = useRouteSearch("tasks");
const {
  tasks,
  columns,
  clients,
  types,
  isLoading,
  error,
  clientNameById,
  categoryNameById,
  categoryColorById,
  load,
  add,
  edit,
  deleteTask,
  move,
} = useTasks();
const { start: startTimer } = useTimer();
const { success: toastSuccess, error: toastError } = useToast();
// The inline errors of the open drawer have no toast: the live region is
// their channel (one channel per message).
const { announce } = useAnnouncer();

type ViewMode = NonNullable<SearchParams<"tasks">["view"]>;
type DueFilter = NonNullable<SearchParams<"tasks">["due"]>;

/** The scope of the popover of filters: active only while it is open. */
const FILTER_SCOPE = "tasks-filter";

const search = ref("");
const saving = ref(false);
const drawerError = ref<string | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);

const view = computed<ViewMode>(() => params.value.view ?? "kanban");

/**
 * The due-date filter (PRD-v4 §8.4, toolbar "Filtros").
 *
 * It lives in the URL: a filtered view can be shared and survives a
 * reload (PRD-v4 §12.5). Since D4 the five pills are inside the "Filtrar"
 * popover: the palette creates the task, so the toolbar keeps one entrance
 * per action and the filter stops being a row of its own.
 */
const dueFilter = computed<DueFilter>(() => params.value.due ?? "todas");

/** How many filters are on: the badge of the trigger of the popover. */
const activeFilters = computed(() => (dueFilter.value === "todas" ? 0 : 1));

const filterOpen = ref(false);
const filterRoot = ref<HTMLElement | null>(null);

const DUE_FILTERS: { id: DueFilter; labelKey: string }[] = [
  { id: "todas", labelKey: "tasks.dueFilter.todas" },
  { id: "vencidas", labelKey: "tasks.dueFilter.vencidas" },
  { id: "hoy", labelKey: "tasks.dueFilter.hoy" },
  { id: "semana", labelKey: "tasks.dueFilter.semana" },
  { id: "sin-fecha", labelKey: "tasks.dueFilter.sinFecha" },
];

function selectDueFilter(next: DueFilter) {
  filterOpen.value = false;
  void set({ due: next });
}

/**
 * The next action of a list the search or the filter emptied: clear both.
 * The tasks exist, so asking for a new one would be the wrong advice.
 */
function clearFilters() {
  search.value = "";
  filterOpen.value = false;
  void set({ due: "todas" });
}

/**
 * A click outside the popover closes it.
 *
 * The listener lives only while the popover is open: a listener that is
 * always on would run on every click of the screen to do nothing.
 */
function onPointerDownOutside(event: PointerEvent) {
  const root = filterRoot.value;
  if (!root) return;
  if (event.target instanceof Node && root.contains(event.target)) return;
  filterOpen.value = false;
}

watch(filterOpen, (isOpen) => {
  if (typeof document === "undefined") return;
  if (isOpen) {
    document.addEventListener("pointerdown", onPointerDownOutside);
    return;
  }
  document.removeEventListener("pointerdown", onPointerDownOutside);
});

onBeforeUnmount(() => {
  if (typeof document === "undefined") return;
  document.removeEventListener("pointerdown", onPointerDownOutside);
});

/**
 * Whether a task passes the due-date filter.
 *
 * "Esta semana" is the only filter that is NOT a bucket: it is "today or
 * within the next seven days", so a task that expires in a month is
 * NOT in it.
 */
function matchesDueFilter(task: Task, filter: DueFilter): boolean {
  switch (filter) {
    case "todas":
      return true;
    case "vencidas":
      return dueBucket(task.dueDate) === "overdue";
    case "hoy":
      return dueBucket(task.dueDate) === "today";
    case "semana":
      return isDueWithinDays(task.dueDate);
    case "sin-fecha":
      return task.dueDate === null;
  }
}

/** The tasks that pass the search box AND the due-date filter. */
const visibleTasks = computed(() => {
  const searched = filterTasks(tasks.value, search.value);
  if (dueFilter.value === "todas") return searched;
  return searched.filter((task) => matchesDueFilter(task, dueFilter.value));
});

/** How many tasks each filter would show (the badge of the pill). */
function dueFilterCount(filter: DueFilter): number {
  return tasks.value.filter((task) => matchesDueFilter(task, filter)).length;
}

/**
 * The Kanban board built from the filtered tasks.
 *
 * The board of `useTasks` groups every task; the filter has to be applied
 * before grouping or the pills would only change the count and leave the
 * board untouched.
 */
const visibleBoard = computed(() =>
  tasksByColumn(visibleTasks.value, columns.value),
);

const taskCount = computed(() => tasks.value.length);

/** The screen has no task at all, whatever the search and the filter say. */
const hasNoTasks = computed(() => tasks.value.length === 0);

/**
 * The empty state of the screen (F59, T15, S2).
 *
 * A screen that says there is nothing and stops there is a dead screen:
 * this one names the next action and carries it. It stays out while the
 * tasks load, so a slow response never looks like an empty account.
 */
const showEmptyState = computed(
  () => !isLoading.value && visibleTasks.value.length === 0,
);

const editingTask = computed(
  () => tasks.value.find((task) => task.id === params.value.edit) ?? null,
);

const drawerOpen = computed(
  () => params.value.drawer === "new" || params.value.edit !== undefined,
);

/** The column the "+" of a kanban column creates into (null = default). */
const newTaskStateId = ref<string | null>(null);

const VIEWS: { id: ViewMode; labelKey: string; icon: typeof PhList }[] = [
  { id: "kanban", labelKey: "baseview.kanban", icon: PhKanban },
  { id: "grilla", labelKey: "baseview.grid", icon: PhSquaresFour },
  { id: "lista", labelKey: "baseview.list", icon: PhList },
];

onMounted(() => {
  void load();
});

function selectView(next: ViewMode) {
  void set({ view: next });
}

function openCreate(stateId: string | null = null) {
  newTaskStateId.value = stateId;
  drawerError.value = null;
  void set({ drawer: "new", edit: "" });
}

function openEdit(taskId: string) {
  drawerError.value = null;
  void set({ edit: taskId, drawer: "" });
}

function closeDrawer() {
  newTaskStateId.value = null;
  return set({ drawer: "", edit: "" });
}

/**
 * Starts a run already linked to the task the drawer was editing (S7).
 *
 * The drawer hands over the stored task, not the unsaved form, so the run
 * carries the four ids the backend needs to answer "how much time went to
 * this client". A failed start keeps the drawer open with the error: a
 * silent close would look like the timer started.
 */
async function onStartTimer(payload: {
  title: string;
  taskId: string | null;
  clientId: string | null;
  typeId: string | null;
  categoryId: string | null;
}) {
  drawerError.value = null;
  try {
    await startTimer(payload);
  } catch {
    drawerError.value = "time.startError";
    announce(t("time.startError"), { politeness: "assertive" });
    return;
  }
  await closeDrawer();
}

async function submitTask(values: {
  title: string;
  description: string | null;
  clientId: string | null;
  typeId: string | null;
  categoryId: string | null;
  dueDate: Date | null;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingTask.value) {
      await edit({ id: editingTask.value.id, ...values });
      toastSuccess(t("feedback.task.updated"));
    } else {
      // The type is optional (PRD-v5 §12.1-3): a task can be created
      // without one, so there is nothing to reject here.
      await add({
        title: values.title,
        description: values.description,
        typeId: values.typeId,
        categoryId: values.categoryId,
        clientId: values.clientId,
        dueDate: values.dueDate,
        ...(newTaskStateId.value ? { stateId: newTaskStateId.value } : {}),
      });
      toastSuccess(t("feedback.task.created"));
    }
    await closeDrawer();
  } catch {
    // The drawer keeps the inline error (PRD-v4 §11.5): a save that fails
    // already says so next to the form, so it adds no toast. The inline
    // message has no channel of its own, so the live region announces it.
    drawerError.value = "config.drawer.saveError";
    announce(t("config.drawer.saveError"), { politeness: "assertive" });
  } finally {
    saving.value = false;
  }
}

/**
 * Deletes the task the drawer confirmed (F51: the confirmation is the
 * caller's, the mutation fires only from the explicit yes).
 *
 * The delete is NOT reversible: the API soft-deletes the row and no
 * endpoint restores it, so a re-created task would lose its id, its place
 * in the column and the timer runs that point at it. That is why it asks
 * first and offers no undo (F53/F55).
 */
async function removeTask(taskId: string) {
  try {
    await deleteTask(taskId);
  } catch {
    // Nothing was deleted and the drawer stays open on the task.
    toastError(t("feedback.task.deleteError"));
    return;
  }
  toastSuccess(t("feedback.task.deleted"));
  await closeDrawer();
}

async function onMove(payload: {
  id: string;
  targetStateId: string;
  index: number;
  columnTasks: Task[];
}) {
  try {
    await move(payload);
  } catch {
    // The composable restored the pre-drag board. Without a word the card
    // just jumps back and the user can try again forever (F56).
    toastError(t("feedback.task.moveError"));
  }
}

/**
 * The shortcuts of the screen (T7, F3).
 *
 * They live in the scope of /tasks: the sheet of `?` lists them next to
 * the ones of the board, and the field guard of the layer keeps them
 * from stealing a keystroke while the search box or the drawer is typed
 * into. A drawer that is open has the focus, so the screen does not
 * create a second task on top of it.
 */
useKeymap(
  [
    {
      key: "n",
      scope: "tasks",
      description: t("shortcuts.tasks.new"),
      handler: (event) => {
        if (drawerOpen.value) return;
        event.preventDefault();
        openCreate();
      },
    },
    {
      key: "/",
      scope: "tasks",
      description: t("shortcuts.tasks.search"),
      handler: (event) => {
        event.preventDefault();
        searchInput.value?.focus();
      },
    },
  ],
  { scope: "tasks" },
);

/**
 * The popover of filters closes with Escape, in a scope of its own that is
 * only active while it is open: an Escape that arrived while it was closed
 * belongs to the drawer or to the screen, not to a popover nobody sees.
 */
useKeymap(
  [
    {
      key: "Escape",
      scope: FILTER_SCOPE,
      description: t("shortcuts.tasks.closeFilter"),
      handler: (event) => {
        event.preventDefault();
        filterOpen.value = false;
      },
    },
  ],
  { scope: () => (filterOpen.value ? FILTER_SCOPE : null) },
);

function clientName(task: Task): string | null {
  return task.clientId ? (clientNameById.value.get(task.clientId) ?? null) : null;
}

function categoryName(task: Task): string | null {
  return task.categoryId
    ? (categoryNameById.value.get(task.categoryId) ?? null)
    : null;
}

function categoryColor(task: Task): string | null {
  return task.categoryId
    ? (categoryColorById.value.get(task.categoryId) ?? null)
    : null;
}
</script>

<template>
  <section class="mx-auto w-full max-w-6xl">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
          {{ t("tasks.title") }}
        </h1>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("tasks.subtitle", { count: taskCount }) }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
        data-testid="tasks-new"
        @click="openCreate()"
      >
        <PhPlus :size="16" weight="bold" />
        {{ t("tasks.new") }}
      </button>
    </header>

    <p v-if="error" class="mt-4 text-sm text-error" data-testid="tasks-error">
      {{ t(error) }}
    </p>

    <!-- Toolbar: pill search + "Filtrar" popover + 3-view switcher
         (PRD-v4 §8.4, D4). -->
    <div class="mt-5 flex flex-wrap items-center justify-between gap-3">
      <label class="relative block w-full max-w-sm">
        <span class="sr-only">{{ t("tasks.search") }}</span>
        <PhMagnifyingGlass
          :size="16"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
        />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          :placeholder="t('tasks.search')"
          class="h-10 w-full rounded-full border border-rule bg-surface pl-9 pr-3 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary focus:border-primary"
          data-testid="tasks-search"
        />
      </label>

      <div class="flex flex-wrap items-center gap-2">
        <!--
          The due-date filter behind one trigger (D4): the five pills left
          the toolbar, the filter itself did not change. The badge says how
          many filters are on, so a filtered list never looks like the whole
          list.
        -->
        <div ref="filterRoot" class="relative">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border border-rule px-3 py-1.5 text-sm text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :aria-expanded="filterOpen"
            :aria-controls="filterOpen ? 'tasks-filter-panel' : undefined"
            data-testid="tasks-filter-trigger"
            @click="filterOpen = !filterOpen"
          >
            <PhSlidersHorizontal :size="16" aria-hidden="true" />
            {{ t("tasks.dueFilter.trigger") }}
            <span
              v-if="activeFilters > 0"
              class="rounded-full bg-primary-subtle px-1.5 text-xs font-medium tabular-nums text-primary-text"
              data-testid="tasks-filter-badge"
            >
              {{ activeFilters }}
            </span>
          </button>

          <div
            v-if="filterOpen"
            id="tasks-filter-panel"
            class="absolute right-0 z-20 mt-2 flex w-max max-w-[min(90vw,32rem)] flex-wrap items-center gap-2 rounded-[var(--radius)] border border-rule bg-surface p-2 shadow-lg"
            role="group"
            :aria-label="t('tasks.dueFilter.label')"
            data-testid="tasks-due-filter"
          >
            <button
              v-for="option in DUE_FILTERS"
              :key="option.id"
              type="button"
              class="rounded-full border px-3 py-1.5 text-sm transition-colors"
              :class="
                dueFilter === option.id
                  ? 'border-primary-hover bg-primary-subtle font-medium text-primary-text'
                  : 'border-rule text-text-secondary hover:bg-zone hover:text-text-primary'
              "
              :aria-pressed="dueFilter === option.id"
              :data-testid="`tasks-due-filter-${option.id}`"
              @click="selectDueFilter(option.id)"
            >
              {{ t(option.labelKey) }}
              <span class="tabular-nums text-xs opacity-70">
                {{ dueFilterCount(option.id) }}
              </span>
            </button>
          </div>
        </div>

        <div
          class="flex gap-1 rounded-full bg-zone p-1"
          role="group"
          :aria-label="t('baseview.switcher')"
        >
          <button
            v-for="option in VIEWS"
            :key="option.id"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors"
            :class="
              view === option.id
                ? 'bg-surface font-medium text-primary-text shadow-sm'
                : 'text-text-secondary hover:text-text-primary'
            "
            :aria-pressed="view === option.id"
            :data-testid="`tasks-view-${option.id}`"
            @click="selectView(option.id)"
          >
            <component :is="option.icon" :size="16" weight="regular" />
            <span class="hidden sm:inline">{{ t(option.labelKey) }}</span>
          </button>
        </div>
      </div>
    </div>

    <!--
      The empty state of the screen (F59, T15): it names the next action and
      carries it. With no task at all the action is the creation; with a
      list emptied by the search or the filter it is clearing them.
    -->
    <div
      v-if="showEmptyState"
      class="mt-5 rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center"
      data-testid="tasks-empty"
    >
      <template v-if="hasNoTasks">
        <p class="text-sm text-text-secondary">{{ t("tasks.emptyTitle") }}</p>
        <button
          type="button"
          class="mt-3 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="tasks-empty-create"
          @click="openCreate()"
        >
          <PhPlus :size="16" weight="bold" />
          {{ t("tasks.emptyAction") }}
        </button>
      </template>
      <template v-else>
        <p class="text-sm text-text-secondary">{{ t("tasks.emptyFiltered") }}</p>
        <button
          type="button"
          class="mt-3 inline-flex items-center gap-2 rounded-full border border-rule px-4 py-2 text-sm text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="tasks-empty-clear"
          @click="clearFilters"
        >
          {{ t("tasks.emptyFilteredAction") }}
        </button>
      </template>
    </div>

    <!-- Kanban (default view of the catalogue). -->
    <div v-if="view === 'kanban'" class="mt-5">
      <div
        v-if="isLoading"
        class="flex gap-4 overflow-hidden"
        aria-hidden="true"
        data-testid="tasks-kanban-loading"
      >
        <div
          v-for="n in 3"
          :key="n"
          class="h-64 w-72 shrink-0 animate-pulse rounded-[var(--radius)] bg-zone lg:w-auto lg:min-w-[14rem] lg:flex-1"
        />
      </div>
      <KanbanBoard
        v-else
        :columns="columns"
        :board="visibleBoard"
        :client-name-by-id="clientNameById"
        :category-name-by-id="categoryNameById"
        :category-color-by-id="categoryColorById"
        @move="onMove"
        @add="openCreate"
        @open="openEdit"
      />
    </div>

    <!-- Grid / list views. -->
    <BaseView
      v-else
      id="tasks-list"
      :toolbar="false"
      :view="view === 'lista' ? 'list' : 'grid'"
      :loading="isLoading"
      :search-placeholder="t('tasks.search')"
    >
      <template #grid>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <TaskCard
            v-for="task in visibleTasks"
            :key="task.id"
            :task="task"
            :client-name="clientName(task)"
            :category-name="categoryName(task)"
            :category-color="categoryColor(task)"
            @open="openEdit"
          />
        </div>
      </template>
      <template #list>
        <ul
          class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface"
        >
          <li
            v-for="task in visibleTasks"
            :key="task.id"
            class="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-text-primary">{{ task.title }}</p>
              <p class="truncate text-xs text-text-secondary">
                {{ clientName(task) ?? t("tasks.noClient") }}
              </p>
            </div>
            <span
              v-if="categoryName(task)"
              class="shrink-0 rounded-full bg-primary-subtle px-2 py-0.5 text-xs text-primary-text"
            >
              {{ categoryName(task) }}
            </span>
          </li>
        </ul>
      </template>
    </BaseView>

    <TaskDrawer
      :open="drawerOpen"
      :initial="editingTask"
      :clients="clients"
      :types="types"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitTask"
      @remove="removeTask"
      @start-timer="onStartTimer"
    />
  </section>
</template>
