<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  filterRuns,
  formatDay,
  formatDuration,
  formatTimeRange,
  startOfDay,
  type TimerRun,
} from "~/domain/time/entities";
import { railTypeTotals, useTimeRail } from "~/composables/use-time-rail";
import { useTimer } from "~/shared/composables/use-timer";
import { useTimeFilters } from "~/shared/composables/use-time-filters";
import { announce } from "~/shared/composables/use-announcer";
import { useKeymap } from "~/composables/use-keymap";
import { listTasks } from "~/infrastructure/task/orpc-task";
import TimerBar from "~/ui/molecules/timer-bar.vue";
import TimeRail from "~/ui/molecules/time-rail.vue";
import TimeDonut from "~/ui/organisms/time-donut.vue";
import {
  PhArrowCounterClockwise,
  PhPlay,
  PhSlidersHorizontal,
} from "~/shared/vendor/icons";

/**
 * /time: the timer and the day as a spatial object (S3, PRD-v4 §8.5).
 *
 * The screen is the timer bar, the three stat cards, the 24 hour rail of the
 * selected day and the sessions of that day in one list. It used to carry
 * two lists that said the same thing twice (the detail by day and the history
 * of a range); the rail now says where the time went and the list says what
 * each session was.
 */
const { t } = useI18n();
const {
  run,
  history,
  elapsedSeconds,
  isRunning,
  isLoading,
  error,
  todaySeconds,
  weekSeconds,
  longest,
  sync,
  start,
  stop,
} = useTimer();

const busy = ref(false);

const {
  taskList,
  typeNames,
  categoryNames,
  clientNames,
  error: filtersError,
  load: loadFilters,
} = useTimeFilters();

/**
 * The tasks the timer bar links to (S7).
 *
 * `useTimeFilters`'s `taskList` keeps only the id and the title it needs
 * for the filter, so the four ids the run is tied to come from the tasks
 * themselves. A failure here leaves the free timer working.
 */
interface TimerTask {
  id: string;
  title: string;
  clientId: string | null;
  typeId: string | null;
  categoryId: string | null;
}

const timerTasks = ref<TimerTask[]>([]);
const timerTasksError = ref<string | null>(null);

async function loadTimerTasks() {
  timerTasksError.value = null;
  try {
    timerTasks.value = (await listTasks()).map((task) => ({
      id: task.id,
      title: task.title,
      clientId: task.clientId,
      typeId: task.typeId,
      categoryId: task.categoryId,
    }));
  } catch {
    timerTasksError.value = "time.loadError";
  }
}

// The day the rail draws. Today by default; the stepper walks the history.
const selectedDay = ref(startOfDay(new Date()));
const isToday = computed(
  () => selectedDay.value.getTime() === startOfDay(new Date()).getTime(),
);

// Filters of the day (PRD-v2 §8.4.3: search + type, category and task). They
// cut the rail and the list together: one object, one set of sessions.
const detailSearch = ref("");
const detailTypeId = ref<string | null>(null);
const detailCategoryId = ref<string | null>(null);
const detailTaskId = ref<string | null>(null);
// The client filter is applied apart from `filterRuns`: the domain filter
// knows the search, the type, the category and the task, not the client.
const detailClientId = ref<string | null>(null);

/**
 * The popover of the filters (T14, F31, D4).
 *
 * The subject of the screen is the day, so the four selects that cut it go
 * behind one trigger, the way /tasks does it. The search stays on screen:
 * it is the control people reach for.
 *
 * The scope of the popover is active only while it is open: an Escape that
 * arrives while it was closed belongs to the screen, not to a popover
 * nobody sees.
 */
const FILTER_SCOPE = "time";

const filterOpen = ref(false);
const filterRoot = ref<HTMLElement | null>(null);
const filterTrigger = ref<HTMLButtonElement | null>(null);

/** How many filters are on: the badge of the trigger of the popover. */
const activeFilters = computed(
  () =>
    [detailTypeId, detailCategoryId, detailTaskId, detailClientId].filter(
      (filter) => filter.value !== null,
    ).length,
);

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
 * The popover closes with Escape, in a scope of its own that is only
 * active while it is open. The focus goes back to the trigger: a keyboard
 * user that closed the popover must not be left with nowhere to go.
 */
useKeymap(
  [
    {
      key: "Escape",
      scope: FILTER_SCOPE,
      description: t("shortcuts.time.closeFilter"),
      handler: (event) => {
        event.preventDefault();
        filterOpen.value = false;
        filterTrigger.value?.focus();
      },
    },
  ],
  { scope: () => (filterOpen.value ? FILTER_SCOPE : null) },
);

onMounted(async () => {
  await sync();
  await loadFilters();
  await loadTimerTasks();
});

const { blocks, laneCount, frame } = useTimeRail({
  runs: history,
  day: selectedDay,
  isRunning,
});

/** The blocks of the day that survive the filters. */
const visibleBlocks = computed(() => {
  const matches = new Set(
    filterRuns(
      blocks.value.map((block) => block.run),
      {
        search: detailSearch.value,
        typeId: detailTypeId.value,
        categoryId: detailCategoryId.value,
        taskId: detailTaskId.value,
      },
    ).map((item) => item.id),
  );
  return blocks.value.filter(
    (block) =>
      matches.has(block.id) &&
      (detailClientId.value === null ||
        block.run.clientId === detailClientId.value),
  );
});

// The rail changes under the eyes of the reader and the select only says
// which one was picked, so the count of what is left is announced.
watch(
  [detailTypeId, detailCategoryId, detailTaskId, detailClientId],
  () => {
    announce(t("time.detail.matching", { count: visibleBlocks.value.length }));
  },
);

/** The seconds of the day the rail draws. */
const dayTotalSeconds = computed(() =>
  visibleBlocks.value.reduce((total, block) => total + block.seconds, 0),
);

/** The summary by type, painted with the colour the rail uses. */
const chartSlices = computed(() =>
  railTypeTotals(visibleBlocks.value, typeNames.value).map((slice) => ({
    // The id must NOT come empty (the donut uses it as the arc key).
    id: slice.id === "" ? "sin-tipo" : slice.id,
    label: slice.label,
    seconds: slice.seconds,
    color: slice.color,
  })),
);

/** An empty day names the next action; a filtered one says why it is empty. */
const railEmptyLabel = computed(() =>
  blocks.value.length === 0 ? t("time.rail.empty") : t("time.detail.empty"),
);

/** The first error to show: the timer's, the catalogs' or the tasks'. */
const shownError = computed(
  () => error.value ?? filtersError.value ?? timerTasksError.value,
);

const runningTypeName = computed(() =>
  run.value?.typeId ? (typeNames.value.get(run.value.typeId) ?? null) : null,
);
const runningCategoryName = computed(() =>
  run.value?.categoryId
    ? (categoryNames.value.get(run.value.categoryId) ?? null)
    : null,
);
const runningClientName = computed(() =>
  run.value?.clientId ? (clientNames.value.get(run.value.clientId) ?? null) : null,
);

function runSubtitle(item: TimerRun): string {
  const parts = [
    item.clientId ? (clientNames.value.get(item.clientId) ?? null) : null,
    item.typeId ? (typeNames.value.get(item.typeId) ?? null) : null,
    item.categoryId ? (categoryNames.value.get(item.categoryId) ?? null) : null,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : t("time.freeTimer");
}

/** The session the rail marks; its row is the one the list highlights. */
const selectedRunId = ref<string | null>(null);

function onSelectBlock(id: string) {
  selectedRunId.value = selectedRunId.value === id ? null : id;
  const block = blocks.value.find((item) => item.id === id);
  if (block && selectedRunId.value) {
    announce(t("time.rail.selected", { title: block.run.title }));
  }
}

function setDay(day: Date) {
  selectedDay.value = startOfDay(day);
  selectedRunId.value = null;
  announce(t("time.rail.dayChanged", { day: formatDay(selectedDay.value) }));
}

function shiftDay(delta: number) {
  const next = new Date(selectedDay.value);
  next.setDate(next.getDate() + delta);
  setDay(next);
}

function goToday() {
  setDay(new Date());
}

async function onStart(payload: {
  title: string;
  taskId: string | null;
  clientId: string | null;
  typeId: string | null;
  categoryId: string | null;
}) {
  busy.value = true;
  try {
    await start(payload);
  } catch {
    error.value = "time.startError";
  } finally {
    busy.value = false;
  }
}

async function onStop() {
  busy.value = true;
  try {
    await stop();
  } catch {
    error.value = "time.stopError";
  } finally {
    busy.value = false;
  }
}

/**
 * Starts a run again from the day (PRD-v2 §8.4: the running one is closed).
 *
 * The row has two buttons and they are not the same action: "Reanudar"
 * (Resume) continues the work (the title and the task), "Reiniciar"
 * (Restart) repeats it exactly as it was (the client, the type and the
 * category come along).
 */
async function onResume(item: TimerRun) {
  await startRun(item, { taskId: item.taskId });
}

async function onRestart(item: TimerRun) {
  await startRun(item, {
    taskId: item.taskId,
    clientId: item.clientId,
    typeId: item.typeId,
    categoryId: item.categoryId,
  });
}

interface StartContext {
  taskId: string | null;
  clientId?: string | null;
  typeId?: string | null;
  categoryId?: string | null;
}

async function startRun(item: TimerRun, context: StartContext) {
  busy.value = true;
  try {
    await start({
      title: item.title,
      taskId: context.taskId ?? null,
      clientId: context.clientId ?? null,
      typeId: context.typeId ?? null,
      categoryId: context.categoryId ?? null,
      origin: "resumed",
    });
  } catch {
    error.value = "time.startError";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl">
    <header>
      <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
        {{ t("time.title") }}
      </h1>
      <p class="mt-1 text-sm text-text-secondary">{{ t("time.subtitle") }}</p>
    </header>

    <p v-if="shownError" class="mt-4 text-sm text-error" data-testid="time-error">
      {{ t(shownError) }}
    </p>

    <div class="mt-5">
      <TimerBar
        :run="run"
        :elapsed-seconds="elapsedSeconds"
        :tasks="timerTasks"
        :type-name="runningTypeName"
        :category-name="runningCategoryName"
        :client-name="runningClientName"
        :busy="busy"
        @start="onStart"
        @stop="onStop"
      />
    </div>

    <!-- Stat cards (PRD-v4 §8.5). -->
    <div class="mt-5 grid gap-4 sm:grid-cols-3">
      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("time.stats.today") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ formatDuration(todaySeconds) }}
        </p>
        <p class="mt-1 text-xs text-text-secondary">
          <span v-if="isRunning" class="text-primary-text">
            {{ t("time.stats.runningNow") }}
          </span>
          <span v-else>{{ t("time.stats.todayHint") }}</span>
        </p>
      </article>

      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("time.stats.week") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ formatDuration(weekSeconds) }}
        </p>
        <p class="mt-1 text-xs text-text-secondary">{{ t("time.stats.weekHint") }}</p>
      </article>

      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("time.stats.longest") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ formatDuration(longest?.durationSeconds ?? 0) }}
        </p>
        <p class="mt-1 truncate text-xs text-text-secondary">
          {{ longest?.title ?? t("time.stats.noRuns") }}
        </p>
      </article>
    </div>

    <!-- The day (S3): the rail of 24 hours and the filters that cut it. -->
    <article class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("time.rail.title") }}
        </h2>
        <div
          class="flex flex-wrap items-center gap-2"
          role="group"
          :aria-label="t('time.rail.dayNavigation')"
        >
          <button
            type="button"
            class="h-8 rounded-md border border-rule px-2 text-xs text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :aria-label="t('time.rail.previousDay')"
            data-testid="time-rail-previous"
            @click="shiftDay(-1)"
          >
            {{ t("time.rail.previousDay") }}
          </button>
          <span
            class="text-sm font-medium tabular-nums text-text-primary"
            data-testid="time-rail-day"
          >
            {{ formatDay(selectedDay) }}
          </span>
          <button
            type="button"
            :disabled="isToday"
            class="h-8 rounded-md border border-rule px-2 text-xs text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
            :aria-label="t('time.rail.nextDay')"
            data-testid="time-rail-next"
            @click="shiftDay(1)"
          >
            {{ t("time.rail.nextDay") }}
          </button>
          <button
            v-if="!isToday"
            type="button"
            class="h-8 rounded-md border border-rule px-2 text-xs text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            data-testid="time-rail-today"
            @click="goToday"
          >
            {{ t("time.rail.today") }}
          </button>
        </div>
      </div>

      <!--
        The search stays on screen and the other four filters go behind one
        trigger (T14, F31, D4): the subject of the screen is the day.
      -->
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <input
          v-model="detailSearch"
          type="search"
          :placeholder="t('time.detail.search')"
          :aria-label="t('time.detail.search')"
          class="h-8 w-full max-w-48 rounded-md border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="detail-search"
        />

        <div ref="filterRoot" class="relative">
          <button
            ref="filterTrigger"
            type="button"
            class="inline-flex h-8 items-center gap-1.5 rounded-md border border-rule px-2 text-xs text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :aria-expanded="filterOpen"
            aria-controls="time-filter-panel"
            data-testid="time-filter-trigger"
            @click="filterOpen = !filterOpen"
          >
            <PhSlidersHorizontal :size="16" aria-hidden="true" />
            {{ t("time.detail.filterTrigger") }}
            <span
              v-if="activeFilters > 0"
              class="rounded-full bg-primary-subtle px-1.5 text-xs font-medium tabular-nums text-primary-text"
              data-testid="time-filter-badge"
            >
              {{ activeFilters }}
            </span>
          </button>

          <!--
            The panel stays in the document and hides itself: the four
            filters are the same four whether the popover is open or closed.
          -->
          <div
            v-show="filterOpen"
            id="time-filter-panel"
            class="absolute left-0 z-20 mt-2 flex w-56 max-w-[90vw] flex-col gap-2 rounded-[var(--radius)] border border-rule bg-surface p-2 shadow-lg"
            role="group"
            :aria-label="t('time.detail.filterLabel')"
            data-testid="time-filter-panel"
          >
            <select
              v-model="detailTypeId"
              class="h-8 w-full rounded-md border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :aria-label="t('time.detail.allTypes')"
              data-testid="detail-type-filter"
            >
              <option :value="null">{{ t("time.detail.allTypes") }}</option>
              <option v-for="[id, name] in typeNames" :key="id" :value="id">
                {{ name }}
              </option>
            </select>
            <select
              v-model="detailCategoryId"
              class="h-8 w-full rounded-md border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :aria-label="t('time.detail.allCategories')"
              data-testid="detail-category-filter"
            >
              <option :value="null">
                {{ t("time.detail.allCategories") }}
              </option>
              <option v-for="[id, name] in categoryNames" :key="id" :value="id">
                {{ name }}
              </option>
            </select>
            <select
              v-model="detailTaskId"
              class="h-8 w-full rounded-md border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :aria-label="t('time.detail.allTasks')"
              data-testid="detail-task-filter"
            >
              <option :value="null">{{ t("time.detail.allTasks") }}</option>
              <option v-for="task in taskList" :key="task.id" :value="task.id">
                {{ task.title }}
              </option>
            </select>
            <select
              v-model="detailClientId"
              class="h-8 w-full rounded-md border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :aria-label="t('time.detail.allClients')"
              data-testid="detail-client-filter"
            >
              <option :value="null">{{ t("time.detail.allClients") }}</option>
              <option v-for="[id, name] in clientNames" :key="id" :value="id">
                {{ name }}
              </option>
            </select>
          </div>
        </div>
      </div>

      <p
        v-if="isLoading"
        class="mt-4 text-sm text-text-secondary"
        data-testid="time-loading"
      >
        {{ t("common.loading") }}
      </p>

      <div v-else class="mt-6">
        <TimeRail
          :blocks="visibleBlocks"
          :lane-count="laneCount"
          :frame="frame"
          :selected-id="selectedRunId"
          :empty-label="railEmptyLabel"
          @select="onSelectBlock"
        />
      </div>
    </article>

    <!-- The sessions of the day: the one list of the screen. -->
    <article
      v-if="visibleBlocks.length > 0"
      class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("time.rail.sessions") }}
        </h2>
        <p class="text-sm font-medium text-primary-text" data-testid="time-total">
          {{ t("time.history.total", { time: formatDuration(dayTotalSeconds) }) }}
        </p>
      </div>

      <ul class="mt-4 divide-y divide-rule">
        <li
          v-for="block in visibleBlocks"
          :key="block.id"
          class="flex flex-wrap items-center gap-3 py-3"
          :class="selectedRunId === block.id ? 'bg-selected' : ''"
          :data-selected="selectedRunId === block.id ? 'true' : 'false'"
          data-testid="time-row"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-text-primary">
              {{ block.run.title }}
            </p>
            <p class="truncate text-xs text-text-secondary">
              {{ runSubtitle(block.run) }}
            </p>
          </div>
          <span
            v-if="block.isRunning"
            class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-primary-text"
            :class="selectedRunId === block.id ? 'bg-surface' : 'bg-primary-subtle'"
            data-testid="time-row-running"
          >
            {{ t("time.rail.running") }}
          </span>
          <span
            v-else
            class="shrink-0 rounded-md bg-zone px-2 py-0.5 text-xs text-text-secondary"
            data-testid="detail-origin"
          >
            {{
              block.run.origin === "resumed"
                ? t("time.origin.resumed")
                : t("time.origin.manual")
            }}
          </span>
          <span class="shrink-0 text-sm tabular-nums text-text-secondary">
            {{ formatTimeRange(block.run) }}
          </span>
          <span class="shrink-0 text-sm font-medium tabular-nums text-text-primary">
            {{ formatDuration(block.seconds) }}
          </span>
          <button
            type="button"
            :disabled="busy"
            class="grid size-8 shrink-0 place-items-center rounded-full text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
            :aria-label="t('time.history.restart')"
            :data-testid="`time-restart-${block.id}`"
            @click="onRestart(block.run)"
          >
            <PhArrowCounterClockwise :size="16" weight="regular" />
          </button>
          <button
            type="button"
            :disabled="busy"
            class="grid size-8 shrink-0 place-items-center rounded-full bg-primary-subtle text-primary-text transition-transform duration-100 ease-out hover:opacity-90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
            :aria-label="t('time.history.resume')"
            :data-testid="`time-resume-${block.id}`"
            @click="onResume(block.run)"
          >
            <PhPlay :size="14" weight="fill" />
          </button>
        </li>
      </ul>
    </article>

    <!-- The summary of the day by type (PRD-v4 §8.5). -->
    <article
      v-if="visibleBlocks.length > 0"
      class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6"
    >
      <h2 class="text-base font-semibold text-text-primary">
        {{ t("time.chart.title") }}
      </h2>
      <div class="mt-4">
        <TimeDonut :slices="chartSlices" />
      </div>
    </article>
  </section>
</template>
