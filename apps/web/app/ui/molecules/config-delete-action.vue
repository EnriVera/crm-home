<script setup lang="ts">
import { ref } from "vue";
import { PhTrash } from "~/shared/vendor/icons";
import InlineConfirm from "~/ui/molecules/inline-confirm.vue";
import Button from "~/ui/molecules/button.vue";

/**
 * The delete action of the /config records (PRD-v2 §8.5: a destructive
 * action never fires from a single click). The trash button swaps to an
 * inline confirmation; the caller only hears about the explicit confirm.
 */
defineProps<{
  /** The label of the delete action. */
  deleteLabel: string;
  /** The question of the confirmation. */
  deleteConfirm: string;
  /** The label of the confirm button. */
  confirmLabel: string;
  /** The label of the cancel button. */
  cancelLabel: string;
}>();

const emit = defineEmits<{
  remove: [];
}>();

const confirming = ref(false);
</script>

<template>
  <Button
    v-if="!confirming"
    variant="danger"
    size="icon"
    :aria-label="deleteLabel"
    data-testid="config-delete"
    @click="confirming = true"
  >
    <PhTrash :size="15" weight="regular" aria-hidden="true" />
  </Button>
  <InlineConfirm
    v-else
    :question="deleteConfirm"
    :confirm-label="confirmLabel"
    :cancel-label="cancelLabel"
    @confirm="
      confirming = false;
      emit('remove');
    "
    @cancel="confirming = false"
  />
</template>
