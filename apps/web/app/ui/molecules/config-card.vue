<script setup lang="ts">
import { PhPencilSimple } from "~/shared/vendor/icons";
import { dataColorVar } from "~/domain/config/entities";
import Button from "~/ui/molecules/button.vue";
import ConfigDeleteAction from "~/ui/molecules/config-delete-action.vue";

/**
 * Entity card of the /config grids (PRD-v4 §8.8: tipos / categorías /
 * estados / monedas). Name + secondary line + edit/delete actions.
 *
 * The catalogue draws a colored dot and a "⋯" menu; the dot is the data
 * color of the record (a token of the palette, PRD-v4 §11.3), and a
 * destructive action hidden behind a menu is worse than two explicit icon
 * buttons, so the card shows what the data supports.
 *
 * Both actions wear the shared `<Button>` (DESIGN.md §12): the edit is a
 * ghost icon button and the delete is the danger one of
 * `config-delete-action.vue`, so a card and a row of the same list are the
 * same control.
 */
defineProps<{
  name: string;
  /** Secondary line (modules, parent type, decimals…). */
  subtitle: string;
  /** The data color token of the record; null = no color. */
  color?: string | null | undefined;
  /** The label of the edit action; undefined hides it (read-only records). */
  editLabel?: string | undefined;
  /** The labels of the delete confirmation; undefined hides the delete. */
  deleteLabels?: DeleteLabels | undefined;
}>();

export interface DeleteLabels {
  action: string;
  confirm: string;
  question: string;
  cancel: string;
}

const emit = defineEmits<{
  edit: [];
  remove: [];
}>();
</script>

<template>
  <article
    class="flex flex-col rounded-[var(--radius)] border border-rule bg-surface p-5 transition-[border-color,transform] duration-150 ease-out hover:-translate-y-px hover:border-primary-hover"
    data-testid="config-card"
  >
    <div class="flex items-start justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <span
          v-if="color"
          class="size-2.5 shrink-0 rounded-full"
          :style="{ backgroundColor: dataColorVar(color) }"
          data-testid="config-card-color"
          aria-hidden="true"
        />
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-text-primary">{{ name }}</p>
          <p class="mt-1 truncate text-xs text-text-secondary">{{ subtitle }}</p>
        </div>
      </div>
      <div v-if="editLabel || deleteLabels" class="flex shrink-0 gap-1">
        <Button
          v-if="editLabel"
          variant="ghost"
          size="icon"
          :aria-label="editLabel"
          data-testid="config-card-edit"
          @click="emit('edit')"
        >
          <PhPencilSimple :size="15" weight="regular" aria-hidden="true" />
        </Button>
        <ConfigDeleteAction
          v-if="deleteLabels"
          :delete-label="deleteLabels.action"
          :delete-confirm="deleteLabels.question"
          :confirm-label="deleteLabels.confirm"
          :cancel-label="deleteLabels.cancel"
          @remove="emit('remove')"
        />
      </div>
    </div>
    <slot />
  </article>
</template>
