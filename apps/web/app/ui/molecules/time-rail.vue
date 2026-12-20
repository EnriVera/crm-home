<script setup lang="ts">
import { ref, watch } from "vue";
import { formatDuration, formatTimeRange } from "~/domain/time/entities";
import type { RailBlock, RailFrame } from "~/composables/use-time-rail";

/**
 * The 24 hour rail of a day (S3, T12).
 *
 * One continuous axis: a block sits where its session started and spans the
 * time it lasted, so two sessions of the same length are the same length on
 * screen and a gap is a gap. The geometry arrives already computed (the
 * composable owns it); this component only paints it.
 *
 * The axis is horizontal on the wide screens and vertical on the narrow
 * ones, where a day is taller than it is wide. Both orientations read the
 * same custom properties, so the blocks keep their place either way.
 */
const props = defineProps<{
  blocks: RailBlock[];
  laneCount: number;
  frame: RailFrame;
  selectedId: string | null;
  /** What the rail says when the day has no sessions to draw. */
  emptyLabel: string;
}>();

const emit = defineEmits<{ select: [id: string] }>();

const { t } = useI18n();

/** The hours of the axis, from 00 to 23. */
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** How much axis stays visible on the left of the framed window. */
const SCROLL_PADDING_PX = 24;

const scroller = ref<HTMLElement | null>(null);

watch(
  () => props.frame,
  (frame) => {
    const element = scroller.value;
    if (!element) return;
    // The rail opens looking at the work, not at midnight.
    element.scrollLeft = Math.max(
      0,
      Math.round(frame.from * element.scrollWidth) - SCROLL_PADDING_PX,
    );
  },
  { immediate: true, flush: "post" },
);

function percent(fraction: number): string {
  return `${(fraction * 100).toFixed(4)}%`;
}

/** The name a screen reader reads for a block: what it was and how long. */
function blockLabel(block: RailBlock): string {
  return `${block.run.title}, ${formatTimeRange(block.run)}, ${formatDuration(block.seconds)}`;
}
</script>

<template>
  <p
    v-if="blocks.length === 0"
    class="rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center text-sm text-text-secondary"
    data-testid="time-rail-empty"
  >
    {{ emptyLabel }}
  </p>

  <div
    v-else
    ref="scroller"
    class="overflow-x-auto"
    role="group"
    :aria-label="t('time.rail.axisLabel')"
    :data-frame-from="frame.from"
    :data-frame-to="frame.to"
    data-testid="time-rail"
  >
    <div class="rail-axis md:min-w-[1152px]">
      <div
        class="rail-track"
        :style="{ '--rail-lane-count': laneCount }"
        data-testid="time-rail-track"
      >
        <span
          v-for="hour in HOURS"
          :key="hour"
          class="rail-hour text-[11px] tabular-nums text-text-secondary"
          :style="{ '--rail-offset': percent(hour / 24) }"
          aria-hidden="true"
        >
          {{ String(hour).padStart(2, "0") }}
        </span>

        <button
          v-for="block in blocks"
          :key="block.id"
          type="button"
          class="rail-block rounded-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :class="[
            block.isRunning ? 'ring-2 ring-primary motion-safe:animate-pulse' : '',
            selectedId === block.id ? 'ring-2 ring-text-primary' : '',
          ]"
          :style="{
            '--rail-offset': percent(block.offset),
            '--rail-size': percent(block.size),
            '--rail-lane': block.lane,
            backgroundColor: block.color,
          }"
          :data-testid="'time-rail-block'"
          :data-offset="block.offset.toFixed(6)"
          :data-size="block.size.toFixed(6)"
          :data-running="block.isRunning ? 'true' : 'false'"
          :data-selected="selectedId === block.id ? 'true' : 'false'"
          :aria-current="block.isRunning ? 'true' : 'false'"
          :aria-pressed="selectedId === block.id ? 'true' : 'false'"
          @click="emit('select', block.id)"
        >
          <span class="sr-only">{{ blockLabel(block) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* One row per lane, so two overlapping sessions never cover each other. */
.rail-track {
  position: relative;
  height: calc(var(--rail-lane-count, 1) * 1.5rem);
  margin-top: 1.25rem;
}

.rail-hour {
  position: absolute;
  top: -1.25rem;
  left: var(--rail-offset);
  transform: translateX(-50%);
}

.rail-block {
  position: absolute;
  top: calc(var(--rail-lane, 0) * 1.5rem);
  height: calc(1.5rem - 2px);
  left: var(--rail-offset);
  /* A two minute session is still a session: it keeps a hit area. */
  width: max(var(--rail-size), 3px);
}

/* The narrow screens read the day top to bottom, like a page. */
@media (max-width: 767px) {
  .rail-track {
    height: 48rem;
  }

  .rail-hour {
    top: var(--rail-offset);
    left: 0;
    transform: translateY(-50%);
  }

  .rail-block {
    top: var(--rail-offset);
    height: max(var(--rail-size), 3px);
    left: calc(var(--rail-lane, 0) * (100% / var(--rail-lane-count, 1)));
    width: calc(100% / var(--rail-lane-count, 1));
  }
}
</style>
