<script setup lang="ts">
import { ref, watch } from "vue";
import type { TaskType, TypeModule } from "~/domain/config/entities";
import { TYPE_MODULES } from "~/domain/config/entities";
import ColorSwatches from "~/ui/molecules/color-swatches.vue";
import EditDrawer from "~/ui/organisms/edit-drawer.vue";

/**
 * "Nuevo tipo" / "Editar tipo" (PRD-v4 §9.2 lateral-derecho-tipo).
 *
 * The catalogue draws Color swatches and a Description field; the API
 * stores the color (`type_color`, a data token) but not the description,
 * so the form edits exactly what persists. The modules chips double as the
 * type's scope: empty = applies to every module.
 */
const props = defineProps<{
  open: boolean;
  /** The type being edited; null = create. */
  initial: TaskType | null;
  submitting?: boolean;
  error?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  submit: [values: { name: string; modules: TypeModule[]; color: string | null }];
}>();

const { t } = useI18n();

const name = ref("");
const modules = ref<TypeModule[]>([]);
const color = ref<string | null>(null);

watch(
  [() => props.open, () => props.initial],
  ([isOpen]) => {
    if (!isOpen) return;
    name.value = props.initial?.name ?? "";
    color.value = props.initial?.color ?? null;
    // Edit keeps the stored modules; create defaults to the tasks module.
    modules.value = props.initial
      ? [...props.initial.modules]
      : (["tasks"] as TypeModule[]);
  },
  // `immediate` so a deep-link that mounts the drawer already open
  // (/?tab=tipos&drawer=new) initializes the fields too. It also re-runs
  // when the record arrives: a deep-link to an edit opens the drawer
  // before the types are loaded.
  { immediate: true },
);

function toggleModule(module: TypeModule) {
  modules.value = modules.value.includes(module)
    ? modules.value.filter((entry) => entry !== module)
    : [...modules.value, module];
}

function onSubmit() {
  const trimmed = name.value.trim();
  if (!trimmed) return;
  emit("submit", { name: trimmed, modules: modules.value, color: color.value });
}
</script>

<template>
  <EditDrawer
    :open="open"
    :title="initial ? t('config.drawer.editType') : t('config.drawer.newType')"
    :submitting="submitting"
    :error="error"
    @close="emit('close')"
    @submit="onSubmit"
  >
    <div class="space-y-5">
      <div>
        <label for="type-name" class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("config.drawer.name") }}
        </label>
        <input
          id="type-name"
          v-model="name"
          type="text"
          required
          class="h-10 w-full rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :placeholder="t('config.drawer.nameTypePlaceholder')"
        />
      </div>

      <fieldset>
        <legend class="mb-1.5 block text-sm font-medium text-text-primary">
          {{ t("config.drawer.modules") }}
        </legend>
        <div class="flex flex-wrap gap-2">
          <!-- The modules are buttons: they carry the ring of the repo
               (F43), so a keyboard user sees the module it is on. -->
          <button
            v-for="module in TYPE_MODULES"
            :key="module"
            type="button"
            class="rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :class="
              modules.includes(module)
                ? 'border-primary bg-primary-subtle text-primary-text'
                : 'border-rule text-text-secondary hover:text-text-primary'
            "
            :aria-pressed="modules.includes(module)"
            :data-testid="`type-module-${module}`"
            @click="toggleModule(module)"
          >
            {{ t(`config.modules.${module}`) }}
          </button>
        </div>
        <p v-if="modules.length === 0" class="mt-1.5 text-xs text-text-secondary">
          {{ t("config.drawer.modulesEmpty") }}
        </p>
      </fieldset>

      <ColorSwatches v-model="color" nullable />
    </div>
  </EditDrawer>
</template>
