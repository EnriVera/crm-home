<script setup lang="ts">
import { watch } from "vue";
import { useCoachmark } from "~/composables/use-coachmark";
import { useAnnouncer } from "~/shared/composables/use-announcer";

/**
 * The first-run coachmark of the timer (F59, T15, S2).
 *
 * The timer bar is the control the time-tracking pitch of the product
 * rests on, and nothing on the screen said what it does or how a run
 * binds to a task. This says both, once, and stays dismissed.
 *
 * It is not a modal: it never takes the focus and it never blocks the
 * control it explains. The reader hears it through the live region, the
 * channel the app uses for anything it has to say out loud.
 */
const { t } = useI18n();
const { visible, dismiss } = useCoachmark("timer");
const { announce } = useAnnouncer();

const emit = defineEmits<{ dismiss: [] }>();

watch(visible, (isVisible) => {
  if (!isVisible) return;
  announce(`${t("coachmark.timer.title")}. ${t("coachmark.timer.body")}`);
});

function onDismiss() {
  dismiss();
  announce(t("coachmark.timer.dismissed"));
  emit("dismiss");
}
</script>

<template>
  <div
    v-if="visible"
    role="note"
    :aria-label="t('coachmark.timer.title')"
    class="mt-2 flex items-start gap-3 rounded-[var(--radius)] border border-rule bg-zone px-4 py-3"
    data-testid="timer-coachmark"
  >
    <div class="min-w-0">
      <p class="text-sm font-medium text-text-primary">
        {{ t("coachmark.timer.title") }}
      </p>
      <p class="mt-1 text-sm text-text-secondary">
        {{ t("coachmark.timer.body") }}
      </p>
    </div>
    <button
      type="button"
      class="shrink-0 rounded-[var(--radius)] border border-rule bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      data-testid="timer-coachmark-dismiss"
      @click="onDismiss"
    >
      {{ t("coachmark.timer.dismiss") }}
    </button>
  </div>
</template>
