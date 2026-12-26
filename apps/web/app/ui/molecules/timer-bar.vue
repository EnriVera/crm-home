<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import type { TimerRun } from "~/domain/time/entities";
import { formatDuration } from "~/domain/time/entities";
import { PhClock, PhPlay, PhSquare } from "~/shared/vendor/icons";
import TimerCoachmark from "~/ui/molecules/timer-coachmark.vue";

/**
 * The timer bar (PRD-v4 §8.5).
 *
 * At rest it is a field to write what you are doing (free timer) with the
 * user's tasks as autocomplete; running it shows the title, the
 * type/category chips, the big clock and the stop button. The 2px green
 * border marks the active state.
 *
 * The autocomplete is the link of the run to the task (S7): picking a
 * task starts the timer already tied to its task, client, type and
 * category. Free text with no task behind it starts a free timer.
 */
const props = defineProps<{
  run: TimerRun | null;
  elapsedSeconds: number;
  /**
   * The user's tasks: the autocomplete AND the link of the run. The ids
   * travel with the title so the timer does not throw the choice away.
   */
  tasks?:
    | {
        id: string;
        title: string;
        clientId: string | null;
        typeId: string | null;
        categoryId: string | null;
      }[]
    | undefined;
  typeName: string | null;
  categoryName: string | null;
  clientName: string | null;
  busy?: boolean | undefined;
}>();

const emit = defineEmits<{
  start: [
    payload: {
      title: string;
      taskId: string | null;
      clientId: string | null;
      typeId: string | null;
      categoryId: string | null;
    },
  ];
  stop: [];
}>();

const { t } = useI18n();

const title = ref("");
const titleInput = ref<HTMLInputElement | null>(null);
/** The datalist id is per instance: two bars would collide on a static one. */
const taskListId = useId();

/**
 * The coachmark explains the field; dismissing it must not drop the focus
 * on the body, so the caret goes back to the field it talks about.
 */
function focusTitle() {
  titleInput.value?.focus();
}

watch(
  () => props.run?.id,
  () => {
    if (!props.run) title.value = "";
  },
);

const isRunning = computed(() => props.run !== null);

/** The clock of the bar: hours are unbounded and the total is clamped at 0. */
const clock = computed(() => {
  const total = Math.max(0, props.elapsedSeconds);
  const hours = String(Math.floor(total / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
});

/**
 * The task the typed title names, if any.
 *
 * The match is on the exact trimmed title; an ambiguous title (two tasks
 * with the same name) resolves to nothing: a free timer is better than a
 * run linked to the wrong task.
 */
function matchTask(trimmed: string) {
  const matches = (props.tasks ?? []).filter(
    (task) => task.title.trim() === trimmed,
  );
  return matches.length === 1 ? matches[0]! : null;
}

function onStart() {
  const trimmed = title.value.trim();
  if (!trimmed) return;
  const task = matchTask(trimmed);
  emit("start", {
    title: trimmed,
    taskId: task?.id ?? null,
    clientId: task?.clientId ?? null,
    typeId: task?.typeId ?? null,
    categoryId: task?.categoryId ?? null,
  });
}
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-3 rounded-full border-2 bg-surface px-5 py-3 transition-colors"
    :class="isRunning ? 'border-primary' : 'border-rule'"
    data-testid="timer-bar"
  >
    <PhClock
      :size="20"
      weight="regular"
      class="shrink-0 text-text-secondary"
      aria-hidden="true"
    />

    <!-- Running: the title and its chips. -->
    <template v-if="isRunning">
      <p class="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">
        {{ run?.title }}
        <span v-if="clientName" class="text-text-secondary">· {{ clientName }}</span>
      </p>
      <span
        v-if="typeName"
        class="shrink-0 rounded-full bg-primary-subtle px-2.5 py-1 text-xs font-medium text-primary-text"
        data-testid="timer-type-chip"
      >
        {{ typeName }}
      </span>
      <span
        v-if="categoryName"
        class="shrink-0 rounded-full bg-zone px-2.5 py-1 text-xs font-medium text-text-secondary"
        data-testid="timer-category-chip"
      >
        {{ categoryName }}
      </span>
      <span
        class="shrink-0 font-semibold tabular-nums text-primary-text"
        data-testid="timer-clock"
      >
        {{ clock }}
      </span>
      <!-- The buttons of the bar carry the ring of the repo (F43): a
           keyboard user has to see the button it is on. -->
      <button
        type="button"
        :disabled="busy"
        class="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform duration-100 ease-out hover:opacity-90 active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :aria-label="t('time.stop')"
        data-testid="timer-stop"
        @click="emit('stop')"
      >
        <PhSquare :size="16" weight="fill" />
      </button>
    </template>

    <!-- At rest: what you are about to do. -->
    <template v-else>
      <label class="min-w-0 flex-1">
        <span class="sr-only">{{ t("time.start") }}</span>
        <input
          ref="titleInput"
          v-model="title"
          type="text"
          :list="taskListId"
          :placeholder="t('time.startPlaceholder')"
          class="h-9 w-full rounded-full border border-rule bg-surface px-4 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="timer-title-input"
          @keydown.enter.prevent="onStart"
        />
      </label>
      <datalist :id="taskListId">
        <option v-for="task in tasks ?? []" :key="task.id" :value="task.title" />
      </datalist>
      <button
        type="button"
        :disabled="busy || title.trim().length === 0"
        class="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform duration-100 ease-out hover:opacity-90 active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :aria-label="t('time.start')"
        data-testid="timer-start"
        @click="onStart"
      >
        <PhPlay :size="16" weight="fill" />
      </button>
    </template>
  </div>

  <!--
    The first-run hint of the bar (F59, T15). It only makes sense where the
    tasks are offered (the datalist of /time): a bar without them cannot
    bind a run, so teaching the binding there would teach something false.
  -->
  <TimerCoachmark v-if="!isRunning && tasks" @dismiss="focusTitle" />
</template>
