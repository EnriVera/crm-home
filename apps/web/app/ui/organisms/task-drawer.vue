<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { Task } from "~/domain/task/entities";
import {
  listCategoriesForType,
  type CategoryOption,
  type ClientOption,
  type TypeOption,
} from "~/infrastructure/task/orpc-task";
import RichTextEditor from "~/shared/vendor/richtext/RichTextEditor.vue";
import EditDrawer from "~/ui/organisms/edit-drawer.vue";
import InlineConfirm from "~/ui/molecules/inline-confirm.vue";

/**
 * "Nueva tarea" / "Editar tarea" (PRD-v4 §9.2 lateral-derecho-tareas,
 * I-05 decision).
 *
 * The drawer edits exactly what the create/update API persists: title
 * (required), description (rich text), client (optional), type (optional
 * and nullable since PRD-v5 §12.1-3), the category cascade (loaded per type
 * through the legacy categories-by-type endpoint) and the due date.
 *
 * NOT in this drawer, per I-05: "Estado inicial" (tasks are always born
 * Pendiente, placed by the kanban column "+" through task_tast_id) and
 * Attachments (Phase 2).
 */
const props = defineProps<{
  open: boolean;
  /** The task being edited; null = create. */
  initial: Task | null;
  clients: ClientOption[];
  types: TypeOption[];
  submitting?: boolean | undefined;
  error?: string | null | undefined;
}>();

const emit = defineEmits<{
  close: [];
  submit: [
    values: {
      title: string;
      description: string | null;
      clientId: string | null;
      typeId: string | null;
      categoryId: string | null;
      dueDate: Date | null;
    },
  ];
  remove: [id: string];
  /**
   * Starts a timer already tied to the edited task (S7). The drawer does
   * not call the timer composable: the view starts the run.
   */
  startTimer: [
    payload: {
      title: string;
      taskId: string;
      clientId: string | null;
      typeId: string | null;
      categoryId: string | null;
    },
  ];
}>();

const { t } = useI18n();

const title = ref("");
const description = ref<string | null>(null);
const clientId = ref<string | null>(null);
const typeId = ref<string | null>(null);
const categoryId = ref<string | null>(null);
const categories = ref<CategoryOption[]>([]);
/** The deadline, as the `YYYY-MM-DD` the input understands. */
const dueDate = ref("");
/**
 * Whether the footer shows the delete confirmation instead of the delete
 * action (F51). The API soft-deletes the row and no endpoint restores it,
 * so the mutation only fires from the explicit yes.
 */
const confirmingDelete = ref(false);

watch(
  () => props.open,
  (isOpen) => {
    // A confirmation belongs to the task that was on screen: it never
    // survives the drawer closing or opening on another row.
    confirmingDelete.value = false;
    if (!isOpen) return;
    title.value = props.initial?.title ?? "";
    description.value = props.initial?.description ?? null;
    clientId.value = props.initial?.clientId ?? null;
    // The type is OPTIONAL (PRD-v5 §12.1-3): a task can live without one.
    // On create the first available type is still preselected, so the
    // common case keeps behaving exactly as before.
    typeId.value = props.initial?.typeId ?? props.types[0]?.id ?? null;
    categoryId.value = props.initial?.categoryId ?? null;
    categories.value = [];
    // The due date is a `timestamptz` but the form edits the DAY: the
    // deadline of a task is a day, and the input cannot hold an instant.
    dueDate.value = props.initial?.dueDate
      ? `${props.initial.dueDate.getFullYear()}-${String(props.initial.dueDate.getMonth() + 1).padStart(2, "0")}-${String(props.initial.dueDate.getDate()).padStart(2, "0")}`
      : "";
    if (typeId.value) void loadCategories(typeId.value);
  },
  { immediate: true },
);

/**
 * The form is saveable with a title. The type is optional (PRD-v5
 * §12.1-3): a task without a type is a valid task.
 */
const canSubmit = computed(() => title.value.trim().length > 0);

watch(
  () => props.types,
  (types) => {
    // The types arrive with the async load: if the drawer is already open
    // without a type chosen, the first one is preselected.
    if (!props.open || typeId.value !== null || types.length === 0) return;
    typeId.value = types[0]!.id;
    void loadCategories(typeId.value);
  },
);

async function loadCategories(id: string) {
  try {
    categories.value = await listCategoriesForType(id);
  } catch {
    categories.value = [];
  }
}

function onTypeChange() {
  // Changing the type clears the category: the categories belong to a
  // type, so the previous one is not a valid choice for the new type.
  categoryId.value = null;
  if (typeId.value) void loadCategories(typeId.value);
}

function onSubmit() {
  const trimmed = title.value.trim();
  if (!trimmed) return;
  emit("submit", {
    title: trimmed,
    description: description.value,
    clientId: clientId.value || null,
    typeId: typeId.value || null,
    // Without a type there are no categories (they come from the type),
    // so the task goes without one.
    categoryId: typeId.value ? categoryId.value || null : null,
    dueDate: dueDate.value ? new Date(`${dueDate.value}T00:00:00`) : null,
  });
}

watch(
  () => props.initial?.id,
  () => {
    confirmingDelete.value = false;
  },
);

function onConfirmDelete() {
  confirmingDelete.value = false;
  emit("remove", props.initial!.id);
}

/**
 * "Empezar a contar" on an existing task: the run is born tied to it, with
 * the title and the four ids the task already has. It does not save the
 * form: the timer follows what is stored.
 */
function onStartTimer() {
  const task = props.initial;
  if (!task) return;
  emit("startTimer", {
    title: task.title,
    taskId: task.id,
    clientId: task.clientId,
    typeId: task.typeId,
    categoryId: task.categoryId,
  });
  // The run is already going: the drawer has nothing left to edit.
  emit("close");
}
</script>

<template>
  <EditDrawer
    :open="open"
    :title="initial ? t('tasks.drawer.editTitle') : t('tasks.drawer.newTitle')"
    :submitting="submitting"
    :save-disabled="!canSubmit"
    :error="error"
    @close="emit('close')"
    @submit="onSubmit"
  >
    <div class="space-y-5">
      <div>
        <label for="task-title" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("tasks.drawer.title") }}
        </label>
        <input
          id="task-title"
          v-model="title"
          type="text"
          required
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :placeholder="t('tasks.drawer.titlePlaceholder')"
        />
      </div>

      <div>
        <span class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("tasks.drawer.description") }}
        </span>
        <RichTextEditor v-model="description" />
      </div>

      <div>
        <label for="task-client" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("tasks.drawer.client") }}
        </label>
        <select
          id="task-client"
          v-model="clientId"
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="task-client"
        >
          <option :value="null">{{ t("tasks.drawer.noClient") }}</option>
          <option v-for="client in clients" :key="client.id" :value="client.id">
            {{ client.name }}
          </option>
        </select>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div>
          <label for="task-type" class="mb-1.5 block text-sm font-medium text-text-primary">
            {{ t("tasks.drawer.type") }}
          </label>
          <select
            id="task-type"
            v-model="typeId"
            class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            data-testid="task-type"
            @change="onTypeChange"
          >
            <option :value="null">{{ t("tasks.drawer.noType") }}</option>
            <option v-for="type in types" :key="type.id" :value="type.id">
              {{ type.name }}
            </option>
          </select>
          <p v-if="types.length === 0" class="mt-1.5 text-xs text-text-secondary">
            {{ t("tasks.drawer.noTypes") }}
          </p>
        </div>
        <div>
          <label for="task-category" class="mb-1.5 block text-sm font-medium text-text-primary">
            {{ t("tasks.drawer.category") }}
          </label>
          <!-- The categories come from the type, so without one there is
               nothing to choose and the save is not blocked
               (PRD-v5 §12.1-3). -->
          <select
            id="task-category"
            v-model="categoryId"
            class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
            :disabled="!typeId"
            :title="!typeId ? t('tasks.drawer.categoryNeedsType') : undefined"
            :aria-describedby="!typeId ? 'task-category-hint' : undefined"
            data-testid="task-category"
          >
            <option :value="null">{{ t("tasks.drawer.noCategory") }}</option>
            <option
              v-for="category in categories"
              :key="category.id"
              :value="category.id"
            >
              {{ category.name }}
            </option>
          </select>
          <!-- The state is perceivable and not only a tooltip: the title
               attribute is not announced and does not exist on touch
               (R-27). -->
          <p
            v-if="!typeId"
            id="task-category-hint"
            class="mt-1.5 text-xs text-text-secondary"
            data-testid="task-category-hint"
          >
            {{ t("tasks.drawer.categoryNeedsType") }}
          </p>
        </div>
      </div>

      <div>
        <label for="task-due-date" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("tasks.drawer.dueDate") }}
        </label>
        <input
          id="task-due-date"
          v-model="dueDate"
          type="date"
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="task-due-date"
        />
        <p class="mt-1.5 text-xs text-text-secondary">
          {{ t("tasks.drawer.dueDateHint") }}
        </p>
      </div>
    </div>

    <template v-if="initial" #footer="{ submitting: saving }">
      <InlineConfirm
        v-if="confirmingDelete"
        class="mr-auto"
        :question="t('tasks.drawer.deleteConfirm')"
        :confirm-label="t('config.card.confirm')"
        :cancel-label="t('config.drawer.cancel')"
        @confirm="onConfirmDelete"
        @cancel="confirmingDelete = false"
      />
      <button
        v-else
        type="button"
        class="mr-auto rounded-[var(--radius)] border border-rule px-4 py-2 text-sm font-medium text-error transition-colors hover:bg-zone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid="task-delete"
        @click="confirmingDelete = true"
      >
        {{ t("tasks.drawer.delete") }}
      </button>
      <button
        type="button"
        class="rounded-[var(--radius)] border border-rule px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-zone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid="task-start-timer"
        @click="onStartTimer"
      >
        {{ t("time.start") }}
      </button>
      <button
        type="button"
        class="rounded-[var(--radius)] border border-rule px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-zone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        @click="emit('close')"
      >
        {{ t("config.drawer.cancel") }}
      </button>
      <button
        type="submit"
        :disabled="saving || !canSubmit"
        class="rounded-[var(--radius)] bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid="drawer-save"
      >
        {{ saving ? t("config.drawer.saving") : t("config.drawer.save") }}
      </button>
    </template>
  </EditDrawer>
</template>
