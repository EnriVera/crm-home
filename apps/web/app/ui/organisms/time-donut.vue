<script setup lang="ts">
import { computed } from "vue";

/**
 * Time donut by type (PRD-v4 §8.5).
 *
 * Implemented with its own SVG and not with unovis: unovis' Vue wrapper
 * (v1.7) did not render the donut arcs in this app (the background ring was
 * left empty). The custom SVG is fully controlled, uses the data palette of
 * the tokens (PRD-v4 §11.3) and does not depend on the library.
 */
const props = defineProps<{
  /** One slice per type: { id, label, seconds, color }. */
  slices: { id: string; label: string; seconds: number; color: string }[];
}>();

const { t } = useI18n();

const SIZE = 100;
const STROKE = 18;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const total = computed(() =>
  props.slices.reduce((sum, slice) => sum + slice.seconds, 0),
);

/**
 * Each slice as a segment of the ring: the `stroke-dasharray` cuts the
 * circle and the `stroke-dashoffset` shifts it to the place it belongs to.
 */
const arcs = computed(() => {
  let consumed = 0;
  return props.slices
    .filter((slice) => slice.seconds > 0)
    .map((slice) => {
      const portion = total.value > 0 ? slice.seconds / total.value : 0;
      const arc = {
        id: slice.id,
        label: slice.label,
        seconds: slice.seconds,
        color: slice.color,
        dasharray: `${portion * CIRCUMFERENCE} ${CIRCUMFERENCE}`,
        dashoffset: -consumed * CIRCUMFERENCE,
      };
      consumed += portion;
      return arc;
    });
});

/** "2h 10m" — the time of the slice. */
function formatSlice(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m`;
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-6">
    <div class="relative size-48 shrink-0" data-testid="time-donut">
      <svg
        viewBox="0 0 100 100"
        class="size-full -rotate-90"
        role="img"
        :aria-label="t('time.chart.title')"
      >
        <circle
          :cx="SIZE / 2"
          :cy="SIZE / 2"
          :r="RADIUS"
          fill="none"
          stroke="var(--color-zone)"
          :stroke-width="STROKE"
        />
        <circle
          v-for="arc in arcs"
          :key="arc.id"
          :cx="SIZE / 2"
          :cy="SIZE / 2"
          :r="RADIUS"
          fill="none"
          :stroke="arc.color"
          :stroke-width="STROKE"
          stroke-linecap="butt"
          :stroke-dasharray="arc.dasharray"
          :stroke-dashoffset="arc.dashoffset"
          data-testid="donut-arc"
        />
      </svg>
      <span
        class="absolute inset-0 grid place-items-center text-center text-sm font-semibold tabular-nums text-text-primary"
        data-testid="donut-total"
      >
        {{ formatSlice(total) }}
      </span>
    </div>

    <!-- Own legend: the real time of each slice. -->
    <ul class="min-w-0 flex-1 space-y-2" data-testid="time-donut-legend">
      <li
        v-for="slice in slices"
        :key="slice.id"
        class="flex items-center gap-2 text-sm"
      >
        <span
          class="size-2.5 shrink-0 rounded-full"
          :style="{ backgroundColor: slice.color }"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 truncate text-text-primary">{{ slice.label }}</span>
        <span class="shrink-0 tabular-nums text-text-secondary">
          {{ formatSlice(slice.seconds) }}
        </span>
      </li>
      <li
        v-if="slices.length === 0"
        class="text-sm text-text-secondary"
        data-testid="time-donut-empty"
      >
        {{ t("time.chart.empty") }}
      </li>
    </ul>
  </div>
</template>
