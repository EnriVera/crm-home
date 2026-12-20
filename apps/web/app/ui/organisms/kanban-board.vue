<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import DragList from "~/shared/vendor/dnd/DragList.vue";
import { sortColumns, type Task, type TaskColumn } from "~/domain/task/entities";
import { dataColorVar } from "~/domain/config/entities";
import TaskCard from "~/ui/molecules/task-card.vue";
import { useKeymap } from "~/composables/use-keymap";
import { useAnnouncer } from "~/shared/composables/use-announcer";
import { PhPlus } from "~/shared/vendor/icons";

/**
 * The board of /tasks (PRD-v4 §8.4): one column per task state, drag & drop
 * between and inside columns via vue-draggable-plus (the vendor wrapper rule
 * points at `vendor/dnd/` for this library — the tasks screen is the only
 * consumer and keeps the import surface reviewed).
 *
 * The board is a controlled view: the drag mutates local copies for the
 * visual, then emits `move` with the semantic intent; the parent applies
 * it optimistically and the resynced board flows back down.
 *
 * Geometry (design audit 003, S6 and S7):
 * - The drop list keeps the 128 px of a full board (`min-h-32`) and the
 *   empty column shows its hint INSIDE that area: the drop zone of an
 *   empty column IS the dashed box, so an empty board reads as empty and
 *   not as broken.
 * - The columns share the width the board has, one share each, with a
 *   floor of 224 px so a card never gets too narrow to read. Below the
 *   desktop breakpoint the board scrolls sideways, one column at a time.
 *
 * Motion (PRD-v4 §11.5 #5/#6): the dragged card lifts (shadow + ring +
 * scale) and settles back on drop.
 */
const props = defineProps<{
  columns: TaskColumn[];
  board: Map<string | null, Task[]>;
  clientNameById: Map<string, string>;
  categoryNameById: Map<string, string>;
  /** The data color of each category (the chip of the card). */
  categoryColorById?: Map<string, string | null>;
}>();

const emit = defineEmits<{
  move: [
    payload: {
      id: string;
      targetStateId: string;
      index: number;
      columnTasks: Task[];
    },
  ];
  add: [stateId: string];
  open: [taskId: string];
}>();

const { t } = useI18n();
const { announce } = useAnnouncer();

/** The scope of the board shortcuts (F4): they only live on the board. */
const KANBAN_SCOPE = "kanban";

/** Local per-column arrays the draggable mutates for the visual drag. */
const local = reactive<Record<string, Task[]>>({});

/**
 * Bumped after every drop to rebuild the columns from the data.
 *
 * vue-draggable-plus moves the DOM node itself and only supports v-model
 * (no `list` prop), so after a drop Vue's diff and Sortable's DOM move
 * disagree and the card can stay visible in the source column. Remounting
 * the columns re-renders them from the (already updated) data.
 */
const epoch = ref(0);

watch(
  () => props.board,
  (board) => {
    for (const column of props.columns) {
      local[column.id] = [...(board.get(column.id) ?? [])];
    }
    // The columns changed: the board may have grown or shrunk, so the
    // scroll hint has to be read again.
    void nextTick(updateScrollState);
  },
  { immediate: true, deep: true },
);

const orderedColumns = () => sortColumns(props.columns);

/** Whether a column holds no task: it shows its hint inside the drop zone. */
function isEmpty(columnId: string): boolean {
  return (local[columnId] ?? []).length === 0;
}

interface DragEndEvent {
  item: HTMLElement;
  from: HTMLElement;
  to: HTMLElement;
  newIndex: number;
}

function columnIdOf(element: HTMLElement | null): string | null {
  return element?.closest("[data-state-id]")?.getAttribute("data-state-id") ?? null;
}

/**
 * The task that was dragged.
 *
 * The id comes from the dragged DOM element, NOT from the list: the
 * `end` event fires BEFORE the v-model array is updated, so reading the
 * array here would pick the wrong task (the one that was at that index).
 */
function draggedTaskId(item: HTMLElement | null): string | null {
  return item?.getAttribute("data-task-id") ?? null;
}

function onEnd(event: DragEndEvent) {
  const targetStateId = columnIdOf(event.to);
  if (!targetStateId) return;
  const movedId = draggedTaskId(event.item);
  if (!movedId) return;
  const targetList = local[targetStateId] ?? [];
  emit("move", {
    id: movedId,
    targetStateId,
    index: event.newIndex,
    // The column WITHOUT the moved task: the API places the task between
    // these neighbors.
    columnTasks: targetList.filter((task) => task.id !== movedId),
  });
  // Rebuild the columns once the parent applied the move, so the DOM
  // matches the data (see the `epoch` note).
  void nextTick(() => {
    epoch.value += 1;
  });
}

/**
 * The keyboard of the board (F4, T7, S2).
 *
 * A card is a button, so Tab reaches it; the arrows move it. A move
 * emits the SAME `move` the drag emits, so the optimistic rebuild, the
 * rollback and the error toast of the feedback layer belong to the
 * keyboard too: a second mutation path would have its own rollback and
 * its own silence.
 *
 * The scheme is the plain one: the arrows act on the focused card, and
 * Tab keeps walking the cards. Nothing is grabbed and nothing is
 * dropped, so there is no state to get stuck in.
 */
type Direction = "up" | "down" | "left" | "right";

/** Where a task sits right now: its column and its index inside it. */
function locate(id: string): { columnId: string; index: number } | null {
  for (const column of orderedColumns()) {
    const list = local[column.id] ?? [];
    const index = list.findIndex((task) => task.id === id);
    if (index >= 0) return { columnId: column.id, index };
  }
  return null;
}

/** The card a keydown came from; null when the focus is not on a card. */
function cardIdOf(event: KeyboardEvent): string | null {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return null;
  const card = target.closest("[data-task-id]");
  if (!card || !scroller.value?.contains(card)) return null;
  return card.getAttribute("data-task-id");
}

function moveCard(id: string, direction: Direction) {
  const at = locate(id);
  if (!at) return;
  const boardColumns = orderedColumns();
  const task = local[at.columnId]?.[at.index];
  if (!task) return;

  let targetStateId = at.columnId;
  let index = at.index;

  if (direction === "up" || direction === "down") {
    const next = at.index + (direction === "up" ? -1 : 1);
    if (next < 0 || next >= (local[at.columnId] ?? []).length) {
      announce(t("tasks.keyboard.edge", { title: task.title }));
      return;
    }
    index = next;
  } else {
    const columnIndex = boardColumns.findIndex(
      (column) => column.id === at.columnId,
    );
    const target = boardColumns[columnIndex + (direction === "left" ? -1 : 1)];
    if (!target) {
      announce(t("tasks.keyboard.edge", { title: task.title }));
      return;
    }
    targetStateId = target.id;
    index = Math.min(at.index, (local[target.id] ?? []).length);
  }

  const columnTasks = (local[targetStateId] ?? []).filter(
    (item) => item.id !== id,
  );

  emit("move", { id, targetStateId, index, columnTasks });

  const column = boardColumns.find((item) => item.id === targetStateId);
  announce(
    t("tasks.keyboard.moved", {
      title: task.title,
      column: column?.name ?? "",
      position: index + 1,
      total: columnTasks.length + 1,
    }),
  );

  // Same remount the drag does, so the DOM matches the data.
  void nextTick(() => {
    epoch.value += 1;
  });
}

function onCardKey(event: KeyboardEvent, direction: Direction) {
  const id = cardIdOf(event);
  if (!id) return;
  // An arrow on a card moves the card; it does not scroll the board.
  event.preventDefault();
  moveCard(id, direction);
}

useKeymap(
  [
    {
      key: "ArrowUp",
      scope: KANBAN_SCOPE,
      description: t("shortcuts.kanban.up"),
      handler: (event) => onCardKey(event, "up"),
    },
    {
      key: "ArrowDown",
      scope: KANBAN_SCOPE,
      description: t("shortcuts.kanban.down"),
      handler: (event) => onCardKey(event, "down"),
    },
    {
      key: "ArrowLeft",
      scope: KANBAN_SCOPE,
      description: t("shortcuts.kanban.left"),
      handler: (event) => onCardKey(event, "left"),
    },
    {
      key: "ArrowRight",
      scope: KANBAN_SCOPE,
      description: t("shortcuts.kanban.right"),
      handler: (event) => onCardKey(event, "right"),
    },
  ],
  { scope: KANBAN_SCOPE },
);

/**
 * The scroller of the board and what is still out of sight.
 *
 * On a phone the board scrolls sideways: the edge that has more board
 * fades out, so the cut of a column reads as "there is more" and not as
 * a broken line of text (design audit 003, S12).
 */
const scroller = ref<HTMLElement | null>(null);
const canScrollLeft = ref(false);
const canScrollRight = ref(false);

function updateScrollState() {
  const element = scroller.value;
  if (!element) return;
  canScrollLeft.value = element.scrollLeft > 1;
  canScrollRight.value =
    element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
}

function onWindowResize() {
  // The layout of the columns follows the window, so the hint is read
  // after the browser reflowed.
  requestAnimationFrame(updateScrollState);
}

onMounted(() => {
  updateScrollState();
  window.addEventListener("resize", onWindowResize);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onWindowResize);
});
</script>

<template>
  <div
    ref="scroller"
    class="flex snap-x snap-proximity items-start gap-4 overflow-x-auto pb-4"
    :class="{
      'board-fade-left': canScrollLeft,
      'board-fade-right': canScrollRight,
    }"
    data-testid="kanban-board"
    @scroll="updateScrollState"
  >
    <section
      v-for="column in orderedColumns()"
      :key="`${column.id}:${epoch}`"
      class="flex w-72 shrink-0 snap-start flex-col lg:w-auto lg:min-w-[14rem] lg:flex-1"
      :data-state-id="column.id"
      :data-testid="`kanban-column-${column.id}`"
    >
      <header class="flex items-center gap-2 px-1 py-2">
        <span
          v-if="column.color"
          class="size-2.5 shrink-0 rounded-full"
          :style="{ backgroundColor: dataColorVar(column.color) }"
          data-testid="kanban-column-color"
          aria-hidden="true"
        />
        <p class="text-sm font-semibold text-text-primary">{{ column.name }}</p>
        <span
          class="rounded-full bg-zone px-2 py-0.5 text-xs text-text-secondary"
          data-testid="kanban-count"
        >
          {{ (local[column.id] ?? []).length }}
        </span>
        <button
          type="button"
          class="ml-auto rounded-full p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :aria-label="t('tasks.addInColumn', { name: column.name })"
          :data-testid="`kanban-add-${column.id}`"
          @click="emit('add', column.id)"
        >
          <PhPlus :size="16" weight="regular" />
        </button>
      </header>

      <!--
        The drop zone and the empty hint share ONE cell: the hint sits on
        top of the drop list (it does not take the pointer, so the list
        still receives the drop) and the area it lives in is the dashed
        box of the empty column. The space of a full board is never dead
        space between the header and the drop zone.
      -->
      <div class="board-cell">
        <DragList
          v-model="local[column.id]!"
          group="tasks"
          class="flex min-h-32 flex-col gap-0 p-0"
          :class="isEmpty(column.id) ? 'border border-dashed border-rule' : ''"
          :data-testid="`kanban-drop-${column.id}`"
          @end="onEnd"
        >
          <template #item="{ item }">
            <TaskCard
              :task="item"
              :client-name="item.clientId ? (clientNameById.get(item.clientId) ?? null) : null"
              :category-name="item.categoryId ? (categoryNameById.get(item.categoryId) ?? null) : null"
              :category-color="item.categoryId ? (categoryColorById?.get(item.categoryId) ?? null) : null"
              @open="emit('open', $event)"
            />
          </template>
        </DragList>

        <p
          v-if="isEmpty(column.id)"
          class="board-cell-hint px-3 text-center text-xs text-text-secondary"
          :data-testid="`kanban-empty-${column.id}`"
        >
          {{ t("tasks.emptyColumn") }}
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* PRD-v4 §11.5 #5: lift while dragging (functional elevation only). */
:deep(.sortable-drag),
:deep([data-testid="task-card"].sortable-drag) {
  border: 0;
  border-radius: 0;
  transform: scale(1.02);
  box-shadow: var(--shadow-elevation);
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}

/*
 * The board is flat (F17, T10, S1): the column is a lane and the card is
 * a row with a hairline.
 *
 * The card is a component of the app and it is also a card in the list of
 * /tasks, so the board is the one that takes the box away from it: no
 * radius, no shadow and no lift on hover. The row that is being dragged
 * is left out of this rule: it is the only thing of the board with
 * elevation.
 */
:deep([data-testid="task-card"]:not(.sortable-drag)) {
  border: 0;
  border-bottom: 1px solid var(--rule);
  border-radius: 0;
  box-shadow: none;
  transform: none;
}

/* The last row of a lane has no line under it. */
:deep([data-testid="task-card"]:last-child) {
  border-bottom: 0;
}

:deep(.sortable-ghost) {
  opacity: 0.6;
}

/*
 * The cell of the drop zone: the drop list and the empty hint occupy it
 * together, so the hint of an empty column lives inside the drop zone
 * instead of under it.
 */
.board-cell {
  display: grid;
}

.board-cell > * {
  grid-area: 1 / 1;
}

/*
 * The hint does not take the pointer: the drop lands on the list that
 * lives under it.
 */
.board-cell-hint {
  pointer-events: none;
  align-self: center;
  justify-self: center;
  max-width: 90%;
}

/*
 * The edge of the board that has more board fades out, so a column cut
 * by the edge of a phone reads as "there is more" and not as a broken
 * word. The mask paints no color of its own: it only takes the alpha
 * of what is under it.
 */
.board-fade-left {
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 32px,
    #000 100%
  );
  mask-image: linear-gradient(to right, transparent 0, #000 32px, #000 100%);
}

.board-fade-right {
  -webkit-mask-image: linear-gradient(
    to right,
    #000 0,
    #000 calc(100% - 32px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    #000 0,
    #000 calc(100% - 32px),
    transparent 100%
  );
}

.board-fade-left.board-fade-right {
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 32px,
    #000 calc(100% - 32px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 32px,
    #000 calc(100% - 32px),
    transparent 100%
  );
}
</style>
