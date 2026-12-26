<script setup lang="ts">
import { PhX } from "~/shared/vendor/icons";

/**
 * An explicit confirmation for a destructive action, inline (PRD-v2 §8.5:
 * deleting never fires from a single click). No modal: the caller swaps
 * its action area for this and emits `confirm` only on the explicit yes.
 *
 * The yes is painted with the error token, not with the accent (T6, F52):
 * the accent is green in every palette, so the most destructive button of
 * the product read as the safe primary action. The cancel stays neutral
 * and quiet, the visually secondary action of the pair.
 */
defineProps<{
  /** The question to confirm. */
  question: string;
  /** The label of the confirm button. */
  confirmLabel: string;
  /** The label of the cancel button. */
  cancelLabel: string;
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();
</script>

<template>
  <div
    class="flex items-center gap-2"
    role="group"
    :aria-label="question"
    data-testid="inline-confirm"
  >
    <span class="text-xs text-text-secondary">{{ question }}</span>
    <button
      type="button"
      class="rounded-[var(--radius)] bg-error px-2 py-1 text-xs font-semibold text-error-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      data-testid="inline-confirm-yes"
      @click="emit('confirm')"
    >
      {{ confirmLabel }}
    </button>
    <button
      type="button"
      class="grid size-6 place-items-center rounded-full text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      :aria-label="cancelLabel"
      data-testid="inline-confirm-no"
      @click="emit('cancel')"
    >
      <PhX :size="14" weight="regular" aria-hidden="true" />
    </button>
  </div>
</template>
