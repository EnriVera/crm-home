<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { stateNameOf } from "~/domain/task/dashboard";
import { dataColorFgVar, dataColorVar } from "~/domain/config/entities";
import { formatRelativeTime, recentActivity } from "~/domain/dashboard/summary";
import { monthFigures, useDashboardMoney } from "~/shared/composables/dashboard-month-money";
import { useClient360, type Client360Row } from "~/composables/use-client-360";
import { formatDuration } from "~/domain/time/entities";
import { PhPlus, PhTimer } from "~/shared/vendor/icons";
import { useDashboard } from "~/shared/composables/use-dashboard";
import { useTimer } from "~/shared/composables/use-timer";
import FinanceBars from "~/ui/organisms/finance-bars.vue";
import RecordList from "~/ui/molecules/record-list.vue";
import RecordRow from "~/ui/molecules/record-row.vue";
import TimerBar from "~/ui/molecules/timer-bar.vue";

const { t, locale } = useI18n();
const {
  tallies,
  recentTasks,
  totalTasks,
  states,
  clients,
  types,
  categories,
  categoryColorById,
  isEmpty,
  isLoading,
  error,
  load,
  incomeTotals,
  expenseTotals,
  financeSeries,
  formatMoney,
} = useDashboard();

// The money of the user: the money cards need it to draw the zero of a
// month without movements (S1). The movements of the last six months
// already come with the dashboard; the names of the money come with this
// list, so the card can say the zero of the month instead of nothing.
const { money, load: loadMoney } = useDashboardMoney();

// The timer: the same composable as /time, so the dashboard clock
// cannot drift from the timer screen (PRD-v4 §8.3: the "Timer activo" card).
const { run, history, elapsedSeconds, sync, stop } = useTimer();
const activity = computed(() => recentActivity(history.value));

/**
 * The hours and the money by client (T13): the query the product claims to
 * be. The clients are already loaded here, so the 360 reuses them.
 */
const {
  rows: clientRows,
  partial: hoursPartial,
  error: client360Error,
  load: loadClient360,
} = useClient360();

const stopping = ref(false);

// The screen is drawn when everything it needs has arrived: the tasks, the
// money and the timer. Before that it says it is loading, so the
// invitation of an empty dashboard does not flash while the data comes.
const ready = ref(false);

onMounted(async () => {
  await Promise.all([load(), loadMoney(), sync()]);
  await loadClient360({ clients: clients.value });
  ready.value = true;
});

const today = computed(() =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: "long" }).format(new Date()),
);

/**
 * The label of the action, without the plus of the message: the plus is
 * an icon now (S13), and a text "+" next to a drawn plus would say the
 * same thing twice.
 */
const newTaskLabel = computed(() => t("dashboard.newTask").replace(/^\+\s*/, ""));

/**
 * The figures of the money of the month (S1).
 *
 * The totals of the month come with the currency of every movement that
 * happened; the currencies that did not move show the zero of the month.
 */
const incomeFigures = computed(() =>
  monthFigures(incomeTotals.value, money.value),
);
const expenseFigures = computed(() =>
  monthFigures(expenseTotals.value, money.value),
);

/**
 * The rows of the figures of the screen (F12).
 *
 * The figures belong to the header, as rows, and not to a box of their
 * own: the screen was boxes inside boxes. Every row carries the label of
 * one thing and its figures, and the money of a month can be more than one
 * figure (one per currency).
 */
const statRows = computed(() => [
  {
    key: "income",
    label: t("dashboard.stats.income"),
    testId: "dashboard-income-total",
    figures: incomeFigures.value.map((total) =>
      formatMoney(total.amount, total.symbol),
    ),
  },
  {
    key: "expense",
    label: t("dashboard.stats.expense"),
    testId: "dashboard-expense-total",
    figures: expenseFigures.value.map((total) =>
      formatMoney(total.amount, total.symbol),
    ),
  },
  {
    key: "tasks",
    label: t("dashboard.stats.activeTasks"),
    testId: "dashboard-tasks-total",
    figures: [String(totalTasks.value)],
  },
  {
    key: "clients",
    label: t("dashboard.stats.clients"),
    testId: "dashboard-clients-total",
    figures: [String(clients.value.length)],
  },
]);

/**
 * What the screen shows (S3).
 *
 * A user with nothing needs ONE invitation, not six boxes that say the
 * same thing. The rest of the screen comes back with the data: a section
 * with nothing to show is not a box, it is noise.
 */
const hasMoney = computed(
  () => incomeTotals.value.length > 0 || expenseTotals.value.length > 0,
);
const hasData = computed(
  () =>
    totalTasks.value > 0 ||
    clients.value.length > 0 ||
    hasMoney.value ||
    activity.value.length > 0,
);
// The invitation: a user with no task has one thing to do.
const showInvitation = computed(
  () => ready.value && !isLoading.value && !error.value && isEmpty.value,
);
// The numbers: they are information once the user has something, zeros
// included (a task in no column is a fact the user needs).
const showSummary = computed(() => ready.value && !isLoading.value && hasData.value);
const showChart = computed(
  () => ready.value && !isLoading.value && financeSeries.value.length > 0,
);
const showRecent = computed(
  () => ready.value && !isLoading.value && recentTasks.value.length > 0,
);
const showActivity = computed(
  () => ready.value && !isLoading.value && activity.value.length > 0,
);
const showTallies = computed(
  () => ready.value && !isLoading.value && totalTasks.value > 0 && tallies.value.length > 0,
);
const showHoursByClient = computed(
  () => ready.value && !isLoading.value && clientRows.value.length > 0,
);

/**
 * The name of the row. A row whose client was deleted keeps its figures and
 * says the client is gone: the movements and the time of a deleted client
 * are history and still count.
 */
function clientLabel(row: Client360Row): string {
  if (row.clientId === null) return t("client360.noClient");
  return row.name ?? t("client360.unknownClient");
}

function stateName(stateId: string) {
  return stateNameOf(states.value, stateId) ?? "";
}

const clientNameById = computed(
  () => new Map(clients.value.map((client) => [client.id, client.name])),
);
const typeNameById = computed(
  () => new Map(types.value.map((type) => [type.id, type.name])),
);
const categoryNameById = computed(
  () => new Map(categories.value.map((category) => [category.id, category.name])),
);

async function onStop() {
  stopping.value = true;
  try {
    await stop();
    await load();
  } finally {
    stopping.value = false;
  }
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl">
    <header
      class="flex flex-wrap items-start justify-between gap-4"
      data-testid="dashboard-header"
    >
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
          {{ t("dashboard.title") }}
        </h1>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("dashboard.subtitle", { date: today }) }}
        </p>

        <!--
          The figures of the screen (F12): they belong to the header, as
          rows, and not to a box of their own. The screen was boxes inside
          boxes: a grid of cards, every card with a grid of boxes of its
          own, and the numbers of the month buried in the middle of it.
        -->
        <dl
          v-if="showSummary"
          class="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1"
          :aria-label="t('dashboard.stats.ariaLabel')"
          data-testid="dashboard-stats"
        >
          <div
            v-for="row in statRows"
            :key="row.key"
            class="flex items-baseline gap-2"
          >
            <dt
              class="text-xs font-medium uppercase tracking-wide text-text-secondary"
            >
              {{ row.label }}
            </dt>
            <dd class="flex items-baseline gap-2">
              <p
                v-for="(figure, index) in row.figures"
                :key="index"
                class="text-lg font-semibold tabular-nums text-text-primary"
                :data-testid="row.testId"
              >
                {{ figure }}
              </p>
            </dd>
          </div>
        </dl>
      </div>
      <!--
        The one solid action of the screen (S2). While the user has no task
        the invitation below owns it: two solid buttons for the same action
        are two invitations to one thing.
      -->
      <NuxtLink
        v-if="ready && !showInvitation"
        to="/tasks"
        class="inline-flex h-8 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid="dashboard-new-task"
      >
        <PhPlus :size="16" weight="bold" />
        {{ newTaskLabel }}
      </NuxtLink>
    </header>

    <p v-if="error" class="mt-4 text-sm text-error" data-testid="dashboard-error">
      {{ t(error) }}
    </p>

    <p
      v-if="client360Error"
      class="mt-4 text-sm text-error"
      data-testid="dashboard-hours-error"
    >
      {{ t(client360Error) }}
    </p>

    <p
      v-if="!ready && !error"
      class="mt-6 text-sm text-text-secondary"
      data-testid="dashboard-loading"
    >
      {{ t("common.loading") }}
    </p>

    <!--
      The invitation (S3): one thing to do, not six boxes that say the
      same. The screen comes back with the data.
    -->
    <div
      v-if="showInvitation"
      class="mt-6 rounded-[var(--radius)] border border-rule bg-surface p-8 text-center"
      data-testid="dashboard-empty"
    >
      <h2 class="text-base font-semibold text-text-primary">
        {{ t("dashboard.emptyTitle") }}
      </h2>
      <div class="mt-4 flex justify-center">
        <NuxtLink
          to="/tasks"
          class="inline-flex h-8 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="dashboard-empty-create-task"
        >
          <PhPlus :size="16" weight="bold" />
          {{ t("dashboard.emptyCreateTask") }}
        </NuxtLink>
      </div>
    </div>

    <!-- The timer card only shows when there is a running timer,
         PRD-v4 §8.3 — absence of data, not a placeholder). -->
    <article
      v-if="run"
      class="mt-6"
      data-testid="dashboard-timer"
    >
      <h2 class="mb-2 text-sm font-medium uppercase tracking-wide text-text-secondary">
        {{ t("dashboard.timerTitle") }}
      </h2>
      <TimerBar
        :run="run"
        :elapsed-seconds="elapsedSeconds"
        :type-name="run.typeId ? (typeNameById.get(run.typeId) ?? null) : null"
        :category-name="run.categoryId ? (categoryNameById.get(run.categoryId) ?? null) : null"
        :client-name="run.clientId ? (clientNameById.get(run.clientId) ?? null) : null"
        :busy="stopping"
        @stop="onStop"
      />
    </article>

    <!-- Ingresos vs gastos (PRD-v2 §8.2, Fase 2). -->
    <section
      v-if="showChart"
      class="mt-6 rounded-[var(--radius)] border border-rule bg-surface p-5"
      aria-labelledby="dashboard-chart-title"
      data-testid="dashboard-chart"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-4">
        <h2
          id="dashboard-chart-title"
          class="text-sm font-semibold uppercase tracking-wide text-text-secondary"
        >
          {{ t("dashboard.chart.title") }}
        </h2>
        <p class="text-xs text-text-secondary">{{ t("dashboard.chart.subtitle") }}</p>
      </div>

      <!-- One chart per money: two currencies are never added together. -->
      <div
        v-for="serie in financeSeries"
        :key="serie.currencyId"
        class="mt-4"
        data-testid="dashboard-chart-series"
      >
        <p class="mb-1 text-sm font-medium text-text-primary">
          {{ serie.symbol }}
        </p>
        <FinanceBars :series="serie" />
      </div>
    </section>

    <div v-if="showRecent || showActivity" class="mt-6 grid gap-4 lg:grid-cols-3">
      <!-- The tasks that come next (2/3 of the width). -->
      <section
        v-if="showRecent"
        :class="showActivity ? 'lg:col-span-2' : 'lg:col-span-3'"
        aria-labelledby="dashboard-recent-title"
      >
        <div class="flex items-baseline justify-between gap-4">
          <h2
            id="dashboard-recent-title"
            class="text-sm font-semibold uppercase tracking-wide text-text-secondary"
          >
            {{ t("dashboard.upcomingTitle") }}
          </h2>
          <NuxtLink
            to="/tasks"
            class="text-sm font-medium text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {{ t("dashboard.viewAll") }}
          </NuxtLink>
        </div>

        <!--
          The list of the shared vocabulary (T9, S1): one frame for the
          rows, and the rows are the shared ones.
        -->
        <div class="mt-3" data-testid="dashboard-recent">
          <RecordList>
            <RecordRow v-for="task in recentTasks" :key="task.id">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">
                  {{ task.title }}
                </p>
                <p class="mt-0.5 truncate text-xs text-text-secondary">
                  {{ task.clientId ? (clientNameById.get(task.clientId) ?? "") : "" }}
                  <span v-if="task.clientId && task.typeId"> · </span>
                  {{ task.typeId ? (typeNameById.get(task.typeId) ?? "") : "" }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  v-if="task.categoryId"
                  class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium"
                  :class="
                    categoryColorById.get(task.categoryId)
                      ? undefined
                      : 'bg-primary-subtle text-primary-text'
                  "
                  :style="
                    categoryColorById.get(task.categoryId)
                      ? {
                          backgroundColor: dataColorVar(
                            categoryColorById.get(task.categoryId) ?? null,
                          ),
                          color: dataColorFgVar(
                            categoryColorById.get(task.categoryId) ?? null,
                          ),
                        }
                      : undefined
                  "
                >
                  {{ categoryNameById.get(task.categoryId) }}
                </span>
                <span
                  class="shrink-0 rounded-md bg-zone px-2 py-0.5 text-xs font-medium text-text-secondary"
                >
                  {{ stateName(task.stateId) }}
                </span>
              </div>
            </RecordRow>
          </RecordList>
        </div>
      </section>

      <!-- The last movements of the timer (1/3 of the width). -->
      <section
        v-if="showActivity"
        aria-labelledby="dashboard-activity-title"
      >
        <h2
          id="dashboard-activity-title"
          class="text-sm font-semibold uppercase tracking-wide text-text-secondary"
        >
          {{ t("dashboard.activityTitle") }}
        </h2>
        <div class="mt-3" data-testid="dashboard-activity">
          <RecordList>
            <RecordRow v-for="item in activity" :key="item.id">
              <div class="flex items-start gap-3">
                <span
                  class="grid size-8 shrink-0 place-items-center rounded-md bg-primary-subtle text-primary-text"
                  aria-hidden="true"
                >
                  <PhTimer :size="15" weight="bold" />
                </span>
                <div class="min-w-0">
                  <p class="truncate text-sm text-text-primary">
                    {{ t("dashboard.activityTimer", { title: item.title }) }}
                  </p>
                  <p class="mt-0.5 text-xs text-text-secondary">
                    {{ formatRelativeTime(item.when) }}
                  </p>
                </div>
              </div>
            </RecordRow>
          </RecordList>
        </div>
      </section>
    </div>

    <!--
      Hours by client (T13): the query the product claims to be. The table
      never claims a total it cannot compute: when the history fills a page
      it says the hours are partial, and the money of a deleted client stays
      in the table under its own row.
    -->
    <section
      v-if="showHoursByClient"
      class="mt-6"
      aria-labelledby="dashboard-hours-title"
      data-testid="dashboard-hours-by-client"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-4">
        <h2
          id="dashboard-hours-title"
          class="text-sm font-semibold uppercase tracking-wide text-text-secondary"
        >
          {{ t("dashboard.hoursByClient.title") }}
        </h2>
        <p
          v-if="hoursPartial"
          class="text-xs text-text-secondary"
          data-testid="dashboard-hours-partial"
        >
          {{ t("dashboard.hoursByClient.partial") }}
        </p>
      </div>

      <div
        class="mt-3 overflow-x-auto rounded-[var(--radius)] border border-rule bg-surface"
      >
        <table class="w-full border-collapse text-sm">
          <caption class="sr-only">
            {{ t("dashboard.hoursByClient.caption") }}
          </caption>
          <thead>
            <tr class="border-b border-rule">
              <th scope="col" class="px-4 py-2 text-left font-medium text-text-secondary">
                {{ t("dashboard.hoursByClient.client") }}
              </th>
              <th scope="col" class="px-4 py-2 text-right font-medium text-text-secondary">
                {{ t("dashboard.hoursByClient.hours") }}
              </th>
              <th scope="col" class="px-4 py-2 text-right font-medium text-text-secondary">
                {{ t("dashboard.hoursByClient.sessions") }}
              </th>
              <th scope="col" class="px-4 py-2 text-right font-medium text-text-secondary">
                {{ t("dashboard.hoursByClient.tasks") }}
              </th>
              <th scope="col" class="px-4 py-2 text-left font-medium text-text-secondary">
                {{ t("dashboard.hoursByClient.money") }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in clientRows"
              :key="row.clientId ?? 'sin-cliente'"
              class="border-b border-rule last:border-b-0"
              data-testid="dashboard-hours-row"
            >
              <th scope="row" class="px-4 py-2 text-left font-normal text-text-primary">
                {{ clientLabel(row) }}
              </th>
              <td class="px-4 py-2 text-right tabular-nums text-text-primary">
                {{ formatDuration(row.seconds) }}
              </td>
              <td class="px-4 py-2 text-right tabular-nums text-text-secondary">
                {{ row.sessions }}
              </td>
              <td class="px-4 py-2 text-right tabular-nums text-text-secondary">
                {{ row.taskCount }}
              </td>
              <td class="px-4 py-2 text-left text-text-secondary">
                <template v-if="row.money.length > 0">
                  <span
                    v-for="money in row.money"
                    :key="money.currencyId"
                    class="block"
                  >
                    {{
                      t("clients.summary.income", {
                        amount: formatMoney(money.income, money.symbol),
                      })
                    }}
                    ·
                    {{
                      t("clients.summary.expense", {
                        amount: formatMoney(money.expense, money.symbol),
                      })
                    }}
                  </span>
                </template>
                <span v-else>{{ t("dashboard.hoursByClient.noMoney") }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- How many tasks each column has (PRD-v2 §8.2). -->
    <section
      v-if="showTallies"
      class="mt-6"
      aria-labelledby="dashboard-states-title"
    >
      <div class="flex items-baseline justify-between gap-4">
        <h2
          id="dashboard-states-title"
          class="text-sm font-semibold uppercase tracking-wide text-text-secondary"
        >
          {{ t("dashboard.statesTitle") }}
        </h2>
        <p class="text-sm text-text-secondary">
          {{ t("dashboard.totalTasks", { count: totalTasks }) }}
        </p>
      </div>

      <!--
        The states of the board (F12, F54): the counts are rows of one
        list, not a card per state. A card per state is a box per state,
        and the screen ends up being boxes inside boxes.
      -->
      <div class="mt-3" data-testid="dashboard-tallies">
        <RecordList>
          <RecordRow v-for="tally in tallies" :key="tally.state.id">
            <span class="truncate text-sm text-text-primary">
              {{ tally.state.name }}
            </span>
            <span class="text-sm font-semibold tabular-nums text-text-primary">
              {{ tally.count }}
            </span>
          </RecordRow>
        </RecordList>
      </div>
    </section>

  </section>
</template>
