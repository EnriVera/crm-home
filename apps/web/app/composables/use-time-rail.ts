import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { startOfDay, type TimerRun } from "~/domain/time/entities";

/**
 * The day rail of /time (S3, T12).
 *
 * The day is a spatial object: every session is a block that sits where it
 * started and spans the time it lasted, on a real 24 hour axis. The geometry
 * lives here, in pure functions, so the screen draws it and the tests assert
 * the contract instead of pixels.
 *
 * The colour of a block comes from the type and never from the position of
 * the run in a list: the slices of the old donut took `index % 8`, so the
 * same type changed colour when the order of the list changed.
 */

/** The seconds of the axis: the rail is one day, from 00:00 to 24:00. */
export const DAY_SECONDS = 86_400;
const DAY_MS = DAY_SECONDS * 1000;

/** How often the clock of the rail moves while a session is open. */
const TICK_MS = 1_000;

/**
 * The data palette of the tokens (PRD-v4 §11.3).
 *
 * A type has no colour of its own on this screen (`listTaskTypes` keeps the
 * id and the name), so the token is derived from the id: the same type is
 * always the same colour, in the rail, in the summary and in any order.
 */
const DATA_COLOR_TOKENS = [
  "var(--color-data-blue)",
  "var(--color-data-pink)",
  "var(--color-data-cyan)",
  "var(--color-data-amber)",
  "var(--color-data-purple)",
  "var(--color-data-red)",
  "var(--color-data-green)",
] as const;

/** A free timer has no type: it takes the neutral token of the palette. */
const FREE_TIMER_COLOR = "var(--color-data-gray)";

/**
 * The colour of a type.
 *
 * The hash is over the id only: no list, no index, no neighbour. A free
 * timer (no type) is the neutral token, which is also what the summary
 * paints for the "Sin tipo" slice.
 */
export function typeColor(typeId: string | null): string {
  if (!typeId) return FREE_TIMER_COLOR;
  let hash = 0;
  for (let index = 0; index < typeId.length; index += 1) {
    hash = (hash * 31 + typeId.charCodeAt(index)) >>> 0;
  }
  return DATA_COLOR_TOKENS[hash % DATA_COLOR_TOKENS.length] ?? FREE_TIMER_COLOR;
}

/** A session on the axis of the day. */
export interface RailBlock {
  id: string;
  run: TimerRun;
  typeId: string | null;
  color: string;
  /** Fraction of the axis where the block starts (0 to 1). */
  offset: number;
  /** Fraction of the axis the block spans (above 0, up to 1). */
  size: number;
  /** The row the block sits in, so two overlapping runs do not cover each other. */
  lane: number;
  /** The seconds the block holds inside the day. */
  seconds: number;
  isRunning: boolean;
}

export interface RailGeometry {
  blocks: RailBlock[];
  laneCount: number;
}

/**
 * The blocks of a day, in the order of the axis.
 *
 * A run that crosses midnight keeps the part that falls inside the day, and
 * a run that does not touch it is not on the rail at all. An open run ends
 * at `now`: its block grows while the timer runs.
 */
export function railGeometry(
  runs: TimerRun[],
  day: Date,
  now: Date,
): RailGeometry {
  const from = startOfDay(day).getTime();
  const to = from + DAY_MS;
  const nowMs = now.getTime();

  const blocks: RailBlock[] = [];
  for (const run of runs) {
    const start = Math.max(run.start.getTime(), from);
    const end = Math.min(run.end ? run.end.getTime() : nowMs, to);
    if (end <= start) continue;
    blocks.push({
      id: run.id,
      run,
      typeId: run.typeId,
      color: typeColor(run.typeId),
      offset: (start - from) / DAY_MS,
      size: (end - start) / DAY_MS,
      lane: 0,
      seconds: Math.floor((end - start) / 1000),
      isRunning: run.end === null,
    });
  }

  // The lanes are assigned on the axis order, so the geometry of a block
  // never depends on the order the runs arrived in.
  const ordered = [...blocks].sort(
    (a, b) => a.offset - b.offset || a.id.localeCompare(b.id),
  );
  const laneEnds: number[] = [];
  for (const block of ordered) {
    const start = block.offset;
    const end = block.offset + block.size;
    const free = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (free === -1) {
      laneEnds.push(end);
      block.lane = laneEnds.length - 1;
    } else {
      laneEnds[free] = end;
      block.lane = free;
    }
  }

  return { blocks: ordered, laneCount: Math.max(1, laneEnds.length) };
}

/** The window of the axis the rail frames: where the sessions are. */
export interface RailFrame {
  from: number;
  to: number;
}

/** How much axis the frame leaves around the sessions, as a fraction. */
const FRAME_PADDING = 0.02;

function clamp(fraction: number): number {
  return Math.min(1, Math.max(0, fraction));
}

/**
 * The window of the day the rail looks at.
 *
 * The live session is the one the rail frames: its block ends at the clock,
 * so the window follows it while it grows. A day with no sessions frames the
 * whole axis.
 */
export function railFrame(blocks: RailBlock[]): RailFrame {
  if (blocks.length === 0) return { from: 0, to: 1 };
  let start = 1;
  let end = 0;
  for (const block of blocks) {
    start = Math.min(start, block.offset);
    end = Math.max(end, block.offset + block.size);
  }
  return {
    from: clamp(start - FRAME_PADDING),
    to: clamp(end + FRAME_PADDING),
  };
}

/** The time of the day by type, for the summary next to the rail. */
export interface RailTypeTotal {
  id: string;
  label: string;
  seconds: number;
  color: string;
}

/**
 * The seconds of the day by type.
 *
 * It sums what the rail shows (the part of each run inside the day) and
 * paints every slice with the colour of its type, so the summary and the
 * rail can never say two different things about the same type.
 */
export function railTypeTotals(
  blocks: RailBlock[],
  typeNames: Map<string, string>,
): RailTypeTotal[] {
  const totals = new Map<string, number>();
  for (const block of blocks) {
    const key = block.typeId ?? "";
    totals.set(key, (totals.get(key) ?? 0) + block.seconds);
  }
  return [...totals.entries()]
    .filter(([, seconds]) => seconds > 0)
    .map(([id, seconds]) => ({
      id,
      label: id === "" ? "Sin tipo" : (typeNames.get(id) ?? "Sin tipo"),
      seconds,
      color: typeColor(id === "" ? null : id),
    }))
    .sort((a, b) => b.seconds - a.seconds);
}

/**
 * The clock of the rail: it moves while a session is open, so the live block
 * grows on its own instead of waiting for a reload.
 */
function useRailClock(active: Ref<boolean>): Ref<Date> {
  const now = ref(new Date());
  let timer: ReturnType<typeof setInterval> | undefined;

  function sync(isActive: boolean) {
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    if (!isActive) return;
    timer = setInterval(() => {
      now.value = new Date();
    }, TICK_MS);
  }

  watch(active, sync, { immediate: true });
  onBeforeUnmount(() => {
    if (timer) clearInterval(timer);
  });

  return now;
}

export interface TimeRailOptions {
  runs: Ref<TimerRun[]>;
  day: Ref<Date>;
  isRunning: Ref<boolean>;
}

/** The rail of a day: the blocks, the lanes they need and the framed window. */
export function useTimeRail(options: TimeRailOptions) {
  const now = useRailClock(options.isRunning);
  const geometry = computed(() =>
    railGeometry(options.runs.value, options.day.value, now.value),
  );
  const blocks = computed(() => geometry.value.blocks);
  const laneCount = computed(() => geometry.value.laneCount);
  const frame = computed(() => railFrame(blocks.value));

  return { now, blocks, laneCount, frame };
}
