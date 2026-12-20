import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TimerRun } from "~/domain/time/entities";
import TimerBar from "~/ui/molecules/timer-bar.vue";

const MESSAGES: Record<string, string> = {
  "time.start": "Empezar a contar",
  "time.startPlaceholder": "¿Qué estás haciendo?",
  "time.stop": "Parar el timer",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

const TASKS = [
  {
    id: "task-1",
    title: "Auditoría web",
    clientId: "c1",
    typeId: "t1",
    categoryId: "k1",
  },
  {
    id: "task-2",
    title: "Landing",
    clientId: null,
    typeId: "t2",
    categoryId: null,
  },
];

function runningRun(overrides: Partial<TimerRun> = {}): TimerRun {
  return {
    id: "r1",
    title: "Auditoría web",
    taskId: "task-1",
    clientId: "c1",
    typeId: "t1",
    categoryId: "k1",
    start: new Date("2026-06-28T09:00:00"),
    end: null,
    durationSeconds: null,
    origin: "manual",
    lastHeartbeat: null,
    ...overrides,
  };
}

describe("timer-bar", () => {
  afterEach(cleanup);

  it("offers the task titles in the datalist", async () => {
    render(TimerBar, {
      props: {
        run: null,
        elapsedSeconds: 0,
        tasks: TASKS,
        typeName: null,
        categoryName: null,
        clientName: null,
      },
    });

    const options = Array.from(
      document.querySelectorAll("datalist option"),
    ).map((option) => option.getAttribute("value"));
    expect(options).toEqual(["Auditoría web", "Landing"]);
    expect(await screen.findByTestId("timer-title-input")).toBeTruthy();
  });

  it("emits the four ids of the task picked from the datalist", async () => {
    const { emitted } = render(TimerBar, {
      props: {
        run: null,
        elapsedSeconds: 0,
        tasks: TASKS,
        typeName: null,
        categoryName: null,
        clientName: null,
      },
    });

    const input = screen.getByTestId("timer-title-input") as HTMLInputElement;
    // Surrounding spaces must not break the match: the title is trimmed.
    await fireEvent.update(input, "  Auditoría web  ");
    await fireEvent.click(screen.getByTestId("timer-start"));

    expect(emitted().start).toEqual([
      [
        {
          title: "Auditoría web",
          taskId: "task-1",
          clientId: "c1",
          typeId: "t1",
          categoryId: "k1",
        },
      ],
    ]);
  });

  it("emits four nulls for free text that matches no task and still starts", async () => {
    const { emitted } = render(TimerBar, {
      props: {
        run: null,
        elapsedSeconds: 0,
        tasks: TASKS,
        typeName: null,
        categoryName: null,
        clientName: null,
      },
    });

    const input = screen.getByTestId("timer-title-input") as HTMLInputElement;
    await fireEvent.update(input, "Café con el cliente");
    const start = screen.getByTestId("timer-start") as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    await fireEvent.click(start);

    expect(emitted().start).toEqual([
      [
        {
          title: "Café con el cliente",
          taskId: null,
          clientId: null,
          typeId: null,
          categoryId: null,
        },
      ],
    ]);
  });

  it("emits four nulls when two tasks share the title (no wrong link)", async () => {
    const { emitted } = render(TimerBar, {
      props: {
        run: null,
        elapsedSeconds: 0,
        tasks: [
          ...TASKS,
          {
            id: "task-3",
            title: "Landing",
            clientId: "c2",
            typeId: "t3",
            categoryId: "k2",
          },
        ],
        typeName: null,
        categoryName: null,
        clientName: null,
      },
    });

    const input = screen.getByTestId("timer-title-input") as HTMLInputElement;
    await fireEvent.update(input, "Landing");
    await fireEvent.click(screen.getByTestId("timer-start"));

    expect(emitted().start).toEqual([
      [
        {
          title: "Landing",
          taskId: null,
          clientId: null,
          typeId: null,
          categoryId: null,
        },
      ],
    ]);
  });

  it("starts on Enter and refuses an empty title", async () => {
    const { emitted } = render(TimerBar, {
      props: {
        run: null,
        elapsedSeconds: 0,
        tasks: TASKS,
        typeName: null,
        categoryName: null,
        clientName: null,
      },
    });

    const input = screen.getByTestId("timer-title-input") as HTMLInputElement;
    await fireEvent.update(input, "   ");
    const start = screen.getByTestId("timer-start") as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(emitted().start).toBeUndefined();

    await fireEvent.update(input, "Auditoría web");
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(emitted().start).toEqual([
      [
        {
          title: "Auditoría web",
          taskId: "task-1",
          clientId: "c1",
          typeId: "t1",
          categoryId: "k1",
        },
      ],
    ]);
  });

  it("still renders the running title, chips, clock and stop", async () => {
    const { emitted } = render(TimerBar, {
      props: {
        run: runningRun(),
        elapsedSeconds: 3661,
        tasks: TASKS,
        typeName: "Diseño",
        categoryName: "Web",
        clientName: "Acme Studio",
      },
    });

    expect(screen.getByTestId("timer-bar").textContent).toContain(
      "Auditoría web",
    );
    expect(screen.getByTestId("timer-bar").textContent).toContain(
      "Acme Studio",
    );
    expect(screen.getByTestId("timer-type-chip").textContent).toContain(
      "Diseño",
    );
    expect(screen.getByTestId("timer-category-chip").textContent).toContain(
      "Web",
    );
    expect(screen.getByTestId("timer-clock").textContent?.trim()).toBe(
      "01:01:01",
    );
    // The input is gone while a timer runs.
    expect(screen.queryByTestId("timer-title-input")).toBeNull();

    await fireEvent.click(screen.getByTestId("timer-stop"));
    expect(emitted().stop).toHaveLength(1);
  });
});
