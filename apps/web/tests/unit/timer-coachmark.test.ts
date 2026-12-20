import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimerRun } from "~/domain/time/entities";
import TimerBar from "~/ui/molecules/timer-bar.vue";
import TimerCoachmark from "~/ui/molecules/timer-coachmark.vue";

/**
 * The coachmark of the timer (F59, T15, S2).
 *
 * The timer bar is the control the time-tracking pitch of the product
 * rests on, and nothing on the screen said what it does or how a run
 * binds to a task. The hint says both, can be dismissed, and stays
 * dismissed.
 */

const MESSAGES: Record<string, string> = {
  "coachmark.timer.title": "Acá corre tu timer",
  "coachmark.timer.body":
    "Escribí qué estás haciendo y elegí una de tus tareas: el timer queda ligado a esa tarea.",
  "coachmark.timer.dismiss": "Entendido",
  "coachmark.timer.dismissed": "Ayuda del timer cerrada",
  "time.start": "Empezar a contar",
  "time.startPlaceholder": "¿Qué estás haciendo?",
  "time.stop": "Parar el timer",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

const { announceMock } = vi.hoisted(() => ({
  announceMock: vi.fn(),
}));

vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
}));

const TASKS = [
  {
    id: "task-1",
    title: "Auditoría web",
    clientId: "c1",
    typeId: "t1",
    categoryId: "k1",
  },
];

function runningRun(): TimerRun {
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
  };
}

beforeEach(() => {
  localStorage.clear();
  announceMock.mockClear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("el coachmark del timer", () => {
  it("se muestra la primera vez y explica cómo se liga a una tarea", async () => {
    render(TimerCoachmark);

    const coachmark = await screen.findByTestId("timer-coachmark");
    expect(coachmark.textContent).toContain("Acá corre tu timer");
    expect(coachmark.textContent).toContain("queda ligado a esa tarea");
  });

  it("se descarta con el botón", async () => {
    render(TimerCoachmark);
    await screen.findByTestId("timer-coachmark");

    await fireEvent.click(screen.getByTestId("timer-coachmark-dismiss"));

    expect(screen.queryByTestId("timer-coachmark")).toBeNull();
  });

  it("no vuelve después de descartarlo", async () => {
    const first = render(TimerCoachmark);
    await screen.findByTestId("timer-coachmark");
    await fireEvent.click(screen.getByTestId("timer-coachmark-dismiss"));
    first.unmount();

    render(TimerCoachmark);

    expect(screen.queryByTestId("timer-coachmark")).toBeNull();
  });

  it("lo anuncia en la región viva cuando aparece", async () => {
    render(TimerCoachmark);
    await screen.findByTestId("timer-coachmark");

    expect(announceMock).toHaveBeenCalledTimes(1);
    expect(announceMock.mock.calls[0]?.[0]).toContain("Acá corre tu timer");
  });

  it("anuncia el descarte", async () => {
    render(TimerCoachmark);
    await screen.findByTestId("timer-coachmark");
    announceMock.mockClear();

    await fireEvent.click(screen.getByTestId("timer-coachmark-dismiss"));

    expect(announceMock).toHaveBeenCalledWith("Ayuda del timer cerrada");
  });
});

describe("el coachmark dentro del timer bar", () => {
  it("acompaña al timer en reposo", async () => {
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

    expect(await screen.findByTestId("timer-coachmark")).toBeDefined();
  });

  it("no tapa el timer mientras corre", async () => {
    render(TimerBar, {
      props: {
        run: runningRun(),
        elapsedSeconds: 10,
        tasks: TASKS,
        typeName: "Diseño",
        categoryName: "Web",
        clientName: "Acme Studio",
      },
    });

    expect(screen.getByTestId("timer-bar")).toBeDefined();
    expect(screen.queryByTestId("timer-coachmark")).toBeNull();
  });

  it("devuelve el foco al campo del timer cuando se descarta", async () => {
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
    await screen.findByTestId("timer-coachmark");

    await fireEvent.click(screen.getByTestId("timer-coachmark-dismiss"));

    expect(document.activeElement).toBe(screen.getByTestId("timer-title-input"));
  });
});
