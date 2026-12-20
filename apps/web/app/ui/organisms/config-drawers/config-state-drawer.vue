<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { TaskState } from "~/domain/config/entities";
import ColorSwatches from "~/ui/molecules/color-swatches.vue";
import EditDrawer from "~/ui/organisms/edit-drawer.vue";

/**
 * "Nuevo estado" / "Editar estado" (PRD-v4 §9.2 lateral-derecho-estado).
 *
 * Position is a "Después de …" select over the existing columns → the
 * index where the new state lands in the board sequence. The catalogue
 * draws Color swatches; `task_state.tast_color` stores them (a data
 * token), so the form edits name + position + color.
 */
const props = defineProps<{
  open: boolean;
  /** The state being edited; null = create. */
  initial: TaskState | null;
  /** The existing states in board order (drives the position select). */
  states: TaskState[];
  submitting?: boolean;
  error?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  // `position` is the index in the final sequence (0 = first column).
  submit: [values: { name: string; position: number; color: string | null }];
}>();

const { t } = useI18n();

const name = ref("");
/** 0 = "Al principio"; i+1 = after the i-th existing state. */
const position = ref(0);
const color = ref<string | null>(null);

/**
 * Fills the fields from the props.
 *
 * It runs when the drawer opens AND when the record or the list arrive:
 * a deep-link that opens the drawer before the states are loaded would
 * otherwise leave the form empty (the edit saved an empty name).
 */
function syncFields(): void {
  if (!props.open) return;
  name.value = props.initial?.name ?? "";
  color.value = props.initial?.color ?? null;
  if (props.initial) {
    const ordered = props.states.filter((s) => s.id !== props.initial!.id);
    const index = ordered.findIndex((s) => s.order > props.initial!.order);
    position.value = index === -1 ? ordered.length : index;
  } else {
    position.value = props.states.length;
  }
}

watch(
  [() => props.open, () => props.initial, () => props.states],
  syncFields,
  // `immediate` so a deep-link that mounts the drawer already open
  // initializes the fields too.
  { immediate: true },
);

const positionOptions = computed(() => {
  const others = props.initial
    ? props.states.filter((s) => s.id !== props.initial!.id)
    : props.states;
  return [
    { value: 0, label: t("config.drawer.positionStart") },
    ...others.map((state, index) => ({
      value: index + 1,
      label: t("config.drawer.positionAfter", { name: state.name }),
    })),
  ];
});

function onSubmit() {
  const trimmed = name.value.trim();
  if (!trimmed) return;
  emit("submit", {
    name: trimmed,
    position: position.value,
    color: color.value,
  });
}
</script>

<template>
  <EditDrawer
    :open="open"
    :title="initial ? t('config.drawer.editState') : t('config.drawer.newState')"
    :submitting="submitting"
    :error="error"
    @close="emit('close')"
    @submit="onSubmit"
  >
    <div class="space-y-5">
      <div>
        <label for="state-name" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("config.drawer.name") }}
        </label>
        <input
          id="state-name"
          v-model="name"
          type="text"
          required
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :placeholder="t('config.drawer.nameStatePlaceholder')"
        />
      </div>

      <div>
        <label for="state-position" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("config.drawer.position") }}
        </label>
        <select
          id="state-position"
          v-model.number="position"
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="state-position"
        >
          <option
            v-for="option in positionOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
      </div>

      <ColorSwatches v-model="color" nullable />
    </div>
  </EditDrawer>
</template>
