import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  railFrame,
  railGeometry,
  railTypeTotals,
  typeColor,
} from "~/composables/use-time-rail";
import type { RailBlock } from "~/composables/use-time-rail";
import TimeRail from "~/ui/molecules/time-rail.vue";
import type { TimerRun } from "~/domain/time/entities";

/**
 * The 24 hour rail of /time (S3, T12).
 *
 * The contract asserted here is the geometry of the day, not pixels: a
 * block sits where its session started and spans the time it lasted, the
 * colour of a type comes from the type and never from its position in a
 * list, the open session is live, and a day with no sessions says what to
 * do next instead of drawing an empty axis.
 */

const DAY = new Date("2026-06-28T00:00:00");
const NOW = new Date("2026-06-28T18:00:00");

function run(overrides: Partial<TimerRun> = {}): TimerRun {
  return {
    id: "r1",
    title: "Auditoría web",
    taskId: null,
    clientId: null,
    typeId: null,
    categoryId: null,
    start: new Date("2026-06-28T09:00:00"),
    end: new Date("2026-06-28T10:00:00"),
    durationSeconds: 3600,
    origin: "manual",
    lastHeartbeat: null,
    ...overrides,
  };
}

const MESSAGES: Record<string, string> = {
  "time.rail.axisLabel": "Línea de tiempo del día",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

function railProps(blocks: RailBlock[], laneCount = 1) {
  return {
    blocks,
    laneCount,
    frame: railFrame(blocks),
    selectedId: null,
    emptyLabel: "Escribí qué estás haciendo y arrancá el timer.",
  };
}

describe("the geometry of the day rail", () => {
  it("positions a block by its real start and duration", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-28T09:00:00"),
          end: new Date("2026-06-28T10:30:00"),
          durationSeconds: 5400,
        }),
      ],
      DAY,
      NOW,
    );

    expect(blocks).toHaveLength(1);
    // 09:00 of a day that starts at 00:00, and 1h30m of the 24 hours.
    expect(blocks[0]?.offset).toBeCloseTo(9 / 24, 6);
    expect(blocks[0]?.size).toBeCloseTo(1.5 / 24, 6);
    expect(blocks[0]?.seconds).toBe(5400);
    expect(laneCount).toBe(1);
  });

  it("keeps only the part of a run that falls inside the day", () => {
    const { blocks } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-27T23:00:00"),
          end: new Date("2026-06-28T01:00:00"),
          durationSeconds: 7200,
        }),
      ],
      DAY,
      NOW,
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.offset).toBe(0);
    expect(blocks[0]?.size).toBeCloseTo(1 / 24, 6);
    expect(blocks[0]?.seconds).toBe(3600);
  });

  it("drops a run that does not touch the day", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-26T09:00:00"),
          end: new Date("2026-06-26T10:00:00"),
        }),
      ],
      DAY,
      NOW,
    );

    expect(blocks).toEqual([]);
    expect(laneCount).toBe(1);
  });

  it("puts two overlapping runs in different lanes", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-28T09:00:00"),
          end: new Date("2026-06-28T11:00:00"),
        }),
        run({
          id: "b",
          start: new Date("2026-06-28T10:00:00"),
          end: new Date("2026-06-28T12:00:00"),
        }),
      ],
      DAY,
      NOW,
    );

    expect(laneCount).toBe(2);
    expect(blocks.map((block) => block.lane)).toEqual([0, 1]);
  });

  it("reuses a lane for runs that do not overlap", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-28T09:00:00"),
          end: new Date("2026-06-28T10:00:00"),
        }),
        run({
          id: "b",
          start: new Date("2026-06-28T11:00:00"),
          end: new Date("2026-06-28T12:00:00"),
        }),
      ],
      DAY,
      NOW,
    );

    expect(laneCount).toBe(1);
    expect(blocks.map((block) => block.lane)).toEqual([0, 0]);
  });

  it("frames the sessions of the day", () => {
    const { blocks } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-28T09:00:00"),
          end: new Date("2026-06-28T10:00:00"),
        }),
      ],
      DAY,
      NOW,
    );

    const frame = railFrame(blocks);
    expect(frame.from).toBeCloseTo(9 / 24 - 0.02, 6);
    expect(frame.to).toBeCloseTo(10 / 24 + 0.02, 6);
  });
});

describe("the colour of a type", () => {
  it("derives the colour from the type", () => {
    expect(typeColor("t1")).toBe(typeColor("t1"));
    expect(typeColor(null)).toBe("var(--color-data-gray)");
  });

  it("does not change when the order of the list changes", () => {
    const runs = [
      run({ id: "a", typeId: "t1" }),
      run({
        id: "b",
        typeId: "t2",
        start: new Date("2026-06-28T11:00:00"),
        end: new Date("2026-06-28T12:00:00"),
      }),
      run({
        id: "c",
        typeId: "t1",
        start: new Date("2026-06-28T13:00:00"),
        end: new Date("2026-06-28T14:00:00"),
      }),
    ];

    const straight = new Map(
      railGeometry(runs, DAY, NOW).blocks.map((block) => [block.id, block.color]),
    );
    const reversed = new Map(
      railGeometry([...runs].reverse(), DAY, NOW).blocks.map((block) => [
        block.id,
        block.color,
      ]),
    );

    expect(reversed).toEqual(straight);
  });

  it("keeps the colour of a type when another type disappears", () => {
    const both = railGeometry(
      [
        run({ id: "a", typeId: "t1" }),
        run({
          id: "b",
          typeId: "t2",
          start: new Date("2026-06-28T11:00:00"),
          end: new Date("2026-06-28T12:00:00"),
        }),
      ],
      DAY,
      NOW,
    ).blocks;
    const alone = railGeometry([run({ id: "a", typeId: "t1" })], DAY, NOW).blocks;

    expect(alone[0]?.color).toBe(both.find((block) => block.id === "a")?.color);
  });

  it("paints the summary of the day with the colour of the rail", () => {
    const { blocks } = railGeometry(
      [
        run({ id: "a", typeId: "t1" }),
        run({
          id: "b",
          typeId: "t2",
          start: new Date("2026-06-28T11:00:00"),
          end: new Date("2026-06-28T12:00:00"),
        }),
      ],
      DAY,
      NOW,
    );

    const totals = railTypeTotals(blocks, new Map([["t1", "Diseño"]]));
    expect(totals.map((total) => total.id)).toEqual(["t1", "t2"]);
    expect(totals[0]?.color).toBe(typeColor("t1"));
    expect(totals[0]?.label).toBe("Diseño");
    expect(totals[1]?.color).toBe(typeColor("t2"));
  });
});

describe("the running session", () => {
  it("ends at the clock and grows with it", () => {
    const open = run({
      id: "live",
      start: new Date("2026-06-28T17:00:00"),
      end: null,
      durationSeconds: null,
    });

    const early = railGeometry([open], DAY, new Date("2026-06-28T17:30:00"))
      .blocks[0];
    const late = railGeometry([open], DAY, new Date("2026-06-28T18:00:00"))
      .blocks[0];

    expect(early?.isRunning).toBe(true);
    expect(early?.size).toBeCloseTo(0.5 / 24, 6);
    expect(late?.size).toBeCloseTo(1 / 24, 6);
    expect(late?.seconds).toBe(3600);
  });
});

describe("the rail", () => {
  afterEach(cleanup);

  it("draws a block where the session was", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "a",
          start: new Date("2026-06-28T09:00:00"),
          end: new Date("2026-06-28T10:30:00"),
        }),
      ],
      DAY,
      NOW,
    );

    render(TimeRail, { props: railProps(blocks, laneCount) });

    const block = screen.getAllByTestId("time-rail-block")[0] as HTMLElement;
    expect(block.getAttribute("data-offset")).toBe("0.375000");
    expect(block.getAttribute("data-size")).toBe("0.062500");
    expect(parseFloat(block.style.getPropertyValue("--rail-offset"))).toBeCloseTo(
      37.5,
      3,
    );
    expect(parseFloat(block.style.getPropertyValue("--rail-size"))).toBeCloseTo(
      6.25,
      3,
    );
    expect(block.getAttribute("data-running")).toBe("false");
    expect(block.getAttribute("aria-current")).toBe("false");
  });

  it("marks the open session as live", () => {
    const { blocks, laneCount } = railGeometry(
      [
        run({
          id: "live",
          start: new Date("2026-06-28T17:00:00"),
          end: null,
          durationSeconds: null,
        }),
      ],
      DAY,
      NOW,
    );

    render(TimeRail, { props: railProps(blocks, laneCount) });

    const block = screen.getAllByTestId("time-rail-block")[0] as HTMLElement;
    expect(block.getAttribute("data-running")).toBe("true");
    expect(block.getAttribute("aria-current")).toBe("true");
  });

  it("renders the empty state when the day has no sessions", () => {
    render(TimeRail, { props: railProps([]) });

    expect(screen.getByTestId("time-rail-empty").textContent).toContain(
      "Escribí qué estás haciendo y arrancá el timer.",
    );
    expect(screen.queryAllByTestId("time-rail-block")).toHaveLength(0);
  });

  it("selects the block that was clicked", async () => {
    const { blocks, laneCount } = railGeometry([run({ id: "a" })], DAY, NOW);
    const { emitted } = render(TimeRail, { props: railProps(blocks, laneCount) });

    await fireEvent.click(screen.getAllByTestId("time-rail-block")[0]!);

    expect(emitted().select).toEqual([["a"]]);
  });
});
