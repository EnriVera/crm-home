<script setup lang="ts">
import { ref, watch } from "vue";
import type { Category, TaskType } from "~/domain/config/entities";
import ColorSwatches from "~/ui/molecules/color-swatches.vue";
import EditDrawer from "~/ui/organisms/edit-drawer.vue";

/**
 * "Nueva categoría" / "Editar categoría" (PRD-v4 §9.2 lateral-derecho-categoria).
 *
 * A category always belongs to a type (`cate_type_id NOT NULL`), so the
 * type select is required. The catalogue draws Color + Description; the
 * DB stores the color (`cate_color`, a data token) but not the
 * description, so the form edits what persists.
 */
const props = defineProps<{
  open: boolean;
  /** The category being edited; null = create. */
  initial: Category | null;
  /** The types the category can belong to. */
  types: TaskType[];
  submitting?: boolean;
  error?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  submit: [values: { name: string; typeId: string; color: string | null }];
}>();

const { t } = useI18n();

const name = ref("");
const typeId = ref("");
const color = ref<string | null>(null);

watch(
  [() => props.open, () => props.initial],
  ([isOpen]) => {
    if (!isOpen) return;
    name.value = props.initial?.name ?? "";
    color.value = props.initial?.color ?? null;
    typeId.value = props.initial?.typeId ?? props.types[0]?.id ?? "";
  },
  // `immediate` so a deep-link that mounts the drawer already open
  // initializes the fields too. It also re-runs when the record arrives:
  // a deep-link to an edit opens the drawer before the categories load.
  { immediate: true },
);

// The types arrive async: if the drawer opened before they loaded, the
// select was empty and "Save" did nothing (the submit aborts without a
// typeId). When they arrive, the first one is preselected.
watch(
  () => props.types,
  (types) => {
    if (!props.open || typeId.value !== "" || types.length === 0) return;
    typeId.value = types[0]!.id;
  },
);

function onSubmit() {
  const trimmed = name.value.trim();
  if (!trimmed || !typeId.value) return;
  emit("submit", { name: trimmed, typeId: typeId.value, color: color.value });
}
</script>

<template>
  <EditDrawer
    :open="open"
    :title="
      initial ? t('config.drawer.editCategory') : t('config.drawer.newCategory')
    "
    :submitting="submitting"
    :error="error"
    @close="emit('close')"
    @submit="onSubmit"
  >
    <div class="space-y-5">
      <div>
        <label
          for="category-name"
          class="mb-1.5 block text-sm font-medium text-text-primary"
        >
          {{ t("config.drawer.name") }}
        </label>
        <input
          id="category-name"
          v-model="name"
          type="text"
          required
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :placeholder="t('config.drawer.nameCategoryPlaceholder')"
        />
      </div>

      <div>
        <label for="category-type" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("config.drawer.type") }}
        </label>
        <select
          id="category-type"
          v-model="typeId"
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="category-type"
        >
          <option v-for="type in types" :key="type.id" :value="type.id">
            {{ type.name }}
          </option>
        </select>
        <p v-if="types.length === 0" class="mt-1.5 text-xs text-text-secondary">
          {{ t("config.drawer.noTypes") }}
        </p>
      </div>

      <ColorSwatches v-model="color" nullable />
    </div>
  </EditDrawer>
</template>
