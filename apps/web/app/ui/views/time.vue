<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  filterRuns,
  formatDay,
  formatDuration,
  formatTimeRange,
  groupByDay,
  groupByType,
  startOfDay,
  startOfWeek,
  totalSeconds,
  type TimerRun,
} from "~/domain/time/entities";
import { useTimer } from "~/shared/composables/use-timer";
import { useTimeFilters } from "~/shared/composables/use-time-filters";
import { listTasks } from "~/infrastructure/task/orpc-task";
import TimerBar from "~/ui/molecules/timer-bar.vue";
import TimeDonut from "~/ui/organisms/time-donut.vue";
import { PhArrowCounterClockwise, PhPlay } from "~/shared/vendor/icons";

/**
 * /time: the timer (PRD-v4 §8.5, PRD-v2 §8.4).
 *
 * Screen in three parts: the timer bar, the three stat cards (today /
 * this week / the task with the most hours) and the history with the range
 * filter.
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

const RANGES = ["hoy", "semana"] as const;
type Range = (typeof RANGES)[number];

const range = ref<Range>("hoy");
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

// Filters of the per-day detail (PRD-v2 §8.4.3: search + type, category and task).
const detailSearch = ref("");
const detailTypeId = ref<string | null>(null);
const detailCategoryId = ref<string | null>(null);
const detailTaskId = ref<string | null>(null);

/** The data palette of the tokens (PRD-v4 §11.3), for the slices. */
const DATA_COLORS = [
  "var(--color-data-blue)",
  "var(--color-data-green)",
  "var(--color-data-pink)",
  "var(--color-data-cyan)",
  "var(--color-data-amber)",
  "var(--color-data-purple)",
  "var(--color-data-red)",
  "var(--color-data-gray)",
];

onMounted(async () => {
  await sync();
  await loadFilters();
  await loadTimerTasks();
});

/** The runs of the selected range. */
const visibleRuns = computed<TimerRun[]>(() => {
  const from = range.value === "hoy" ? startOfDay(new Date()) : startOfWeek(new Date());
  return history.value.filter((item) => item.start >= from);
});

/** The total of the visible range (the footer of the history card). */
const rangeTotalSeconds = computed(() => {
  const now = new Date();
  const from = range.value === "hoy" ? startOfDay(now) : startOfWeek(now);
  return totalSeconds(visibleRuns.value, from, now, now);
});

/** The donut: the time of the range by type. */
const chartSlices = computed(() => {
  const byType = groupByType(visibleRuns.value, typeNames.value, new Date());
  return byType
    // A slice of 0 seconds is not visible: drop it, an empty id breaks.
    .filter((slice) => slice.seconds > 0)
    .map((slice, index) => ({
      // The id must NOT come empty (unovis uses it as the arc key).
      id: slice.id === "" ? "sin-tipo" : slice.id,
      label: slice.label,
      seconds: slice.seconds,
      // The color comes after the filter: with the empty slices in the
      // list, the palette had gaps (the blue was skipped).
      color: DATA_COLORS[index % DATA_COLORS.length] ?? DATA_COLORS[0]!,
    }));
});

/** The detail by day (PRD-v2 §8.4.3), with the filters applied. */
const detailGroups = computed(() =>
  groupByDay(
    filterRuns(history.value, {
      search: detailSearch.value,
      typeId: detailTypeId.value,
      categoryId: detailCategoryId.value,
      taskId: detailTaskId.value,
    }),
  ),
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
 * Starts a run again from the history (PRD-v2 §8.4: the running one is closed).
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

    <!-- Chart: the time of the range by type (PRD-v4 §8.5). -->
    <article class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6">
      <h2 class="text-base font-semibold text-text-primary">
        {{ t("time.chart.title") }}
      </h2>
      <div class="mt-4">
        <TimeDonut :slices="chartSlices" />
      </div>
    </article>

    <!-- Detail by day (PRD-v2 §8.4.3): search + filters by type,
         category and task. -->
    <article class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("time.detail.title") }}
        </h2>
        <div class="flex flex-wrap items-center gap-2">
          <input
            v-model="detailSearch"
            type="search"
            :placeholder="t('time.detail.search')"
            :aria-label="t('time.detail.search')"
            class="h-9 w-full max-w-48 rounded-full border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            data-testid="detail-search"
          />
          <select
            v-model="detailTypeId"
            class="h-9 rounded-full border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
            class="h-9 rounded-full border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
            class="h-9 rounded-full border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :aria-label="t('time.detail.allTasks')"
            data-testid="detail-task-filter"
          >
            <option :value="null">{{ t("time.detail.allTasks") }}</option>
            <option v-for="task in taskList" :key="task.id" :value="task.id">
              {{ task.title }}
            </option>
          </select>
        </div>
      </div>

      <p
        v-if="detailGroups.length === 0"
        class="mt-4 rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center text-sm text-text-secondary"
        data-testid="detail-empty"
      >
        {{ t("time.detail.empty") }}
      </p>

      <div v-else class="mt-4 space-y-6">
        <section
          v-for="group in detailGroups"
          :key="group.day"
          data-testid="detail-day"
        >
          <h3 class="text-sm font-semibold text-text-primary">
            {{ formatDay(group.date) }}
          </h3>
          <ul class="mt-2 divide-y divide-rule rounded-[var(--radius)] border border-rule">
            <li
              v-for="item in group.runs"
              :key="item.id"
              class="flex flex-wrap items-center gap-3 px-4 py-3"
            >
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-text-primary">{{ item.title }}</p>
                <p class="truncate text-xs text-text-secondary">{{ runSubtitle(item) }}</p>
              </div>
              <span
                class="shrink-0 rounded-full bg-zone px-2 py-0.5 text-xs text-text-secondary"
                data-testid="detail-origin"
              >
                {{
                  item.origin === "resumed"
                    ? t("time.origin.resumed")
                    : t("time.origin.manual")
                }}
              </span>
              <span class="shrink-0 text-sm tabular-nums text-text-secondary">
                {{ formatTimeRange(item) }}
              </span>
              <span class="shrink-0 text-sm font-medium tabular-nums text-text-primary">
                {{ formatDuration(item.durationSeconds ?? 0) }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </article>

    <!-- History (PRD-v4 §8.5). -->
    <article class="mt-5 rounded-[var(--radius)] border border-rule bg-surface p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-text-primary">
          {{ range === "hoy" ? t("time.history.today") : t("time.history.week") }}
        </h2>
        <div
          class="flex gap-1 rounded-full bg-zone p-1"
          role="group"
          :aria-label="t('time.history.range')"
        >
          <button
            v-for="option in RANGES"
            :key="option"
            type="button"
            class="rounded-full px-3 py-1 text-xs transition-colors"
            :class="
              range === option
                ? 'bg-surface font-medium text-primary-text shadow-sm'
                : 'text-text-secondary hover:text-text-primary'
            "
            :aria-pressed="range === option"
            :data-testid="`time-range-${option}`"
            @click="range = option"
          >
            {{ t(`time.range.${option}`) }}
          </button>
        </div>
      </div>

      <p
        v-if="isLoading"
        class="mt-4 text-sm text-text-secondary"
        data-testid="time-loading"
      >
        {{ t("common.loading") }}
      </p>

      <p
        v-else-if="visibleRuns.length === 0"
        class="mt-4 rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center text-sm text-text-secondary"
        data-testid="time-empty"
      >
        {{ t("time.history.empty") }}
      </p>

      <ul v-else class="mt-4 divide-y divide-rule">
        <li
          v-for="item in visibleRuns"
          :key="item.id"
          class="flex flex-wrap items-center gap-3 py-3"
          data-testid="time-row"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-text-primary">{{ item.title }}</p>
            <p class="truncate text-xs text-text-secondary">{{ runSubtitle(item) }}</p>
          </div>
          <span class="shrink-0 text-sm tabular-nums text-text-secondary">
            {{ formatTimeRange(item) }}
          </span>
          <span class="shrink-0 text-sm font-medium tabular-nums text-text-primary">
            {{ formatDuration(item.durationSeconds ?? 0) }}
          </span>
          <button
            type="button"
            :disabled="busy"
            class="grid size-8 shrink-0 place-items-center rounded-full text-text-secondary transition-colors hover:bg-zone hover:text-text-primary disabled:opacity-60"
            :aria-label="t('time.history.restart')"
            :data-testid="`time-restart-${item.id}`"
            @click="onRestart(item)"
          >
            <PhArrowCounterClockwise :size="16" weight="regular" />
          </button>
          <button
            type="button"
            :disabled="busy"
            class="grid size-8 shrink-0 place-items-center rounded-full bg-primary-subtle text-primary-text transition-transform duration-100 ease-out hover:opacity-90 active:scale-95 disabled:opacity-60"
            :aria-label="t('time.history.resume')"
            :data-testid="`time-resume-${item.id}`"
            @click="onResume(item)"
          >
            <PhPlay :size="14" weight="fill" />
          </button>
        </li>
      </ul>

      <p
        v-if="visibleRuns.length > 0"
        class="mt-4 text-right text-sm font-medium text-primary-text"
        data-testid="time-total"
      >
        {{ t("time.history.total", { time: formatDuration(rangeTotalSeconds) }) }}
      </p>
    </article>
  </section>
</template>
