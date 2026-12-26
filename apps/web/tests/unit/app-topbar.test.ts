import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimerRun } from "~/domain/time/entities";
import { routes } from "~/router/routes";
import AppTopbar from "~/ui/organisms/app-topbar.vue";

/**
 * The page bar (DESIGN.md §4).
 *
 * Three things are checked here: the accessible name of the collapse button
 * (it has to describe the ACTION, not the region: WCAG 4.1.2), the touch
 * target of the theme button (R-03: the drawn control stays at 32 px and its
 * hit area reaches 44 px) and the identity the bar carries since T8 (F1, F2,
 * F16): the screen it is on, read from the route, and the timer that is
 * running, read from the composable the timer bar reads.
 */

const { timerState, syncMock } = await vi.hoisted(async () => {
  // Dynamic import on purpose: vi.hoisted runs before the static imports of
  // the module are evaluated (same pattern as tests/unit/tasks.test.ts).
  const { ref } = await import("vue");
  return {
    timerState: {
      run: ref<TimerRun | null>(null),
      elapsedSeconds: ref(0),
    },
    syncMock: vi.fn(async () => {}),
  };
});

vi.mock("~/shared/composables/use-timer", () => ({
  useTimer: () => ({
    run: timerState.run,
    elapsedSeconds: timerState.elapsedSeconds,
    sync: syncMock,
  }),
}));

vi.stubGlobal("defineI18nConfig", (factory: () => unknown) => factory());

// Dynamic import on purpose: `i18n.config.ts` calls the auto-import of Nuxt
// `defineI18nConfig` when it is evaluated, so the stub of the global has to
// be in place BEFORE the module runs (same pattern as i18n-keys.test.ts).
const i18n = (await import("../../i18n/i18n.config")).default as {
  messages: { es: Record<string, unknown> };
};

/** The Spanish message of a dotted key, or undefined when it does not exist. */
function message(key: string): string | undefined {
  const value = key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      i18n.messages.es,
    );
  return typeof value === "string" ? value : undefined;
}

/** The real messages: the bar speaks the Spanish of the product. */
function t(key: string): string {
  return message(key) ?? key;
}

vi.stubGlobal("useI18n", () => ({ t }));

/** The route the bar reads its identity from. */
const routeState: {
  name: string | undefined;
  path: string;
  fullPath: string;
  query: Record<string, string>;
} = { name: undefined, path: "/dashboard", fullPath: "/dashboard", query: {} };

vi.stubGlobal("useRoute", () => routeState);

/** The screens of the shell, from the route table. */
const shellRoutes = routes.filter((route) => route.meta?.auth === true);

function renderTopbar() {
  return render(AppTopbar, { props: { section: "Dashboard" } });
}

/** Renders the bar on the screen the route names. */
function renderTopbarOn(name: string, path: string) {
  routeState.name = name;
  routeState.path = path;
  routeState.fullPath = path;
  return renderTopbar();
}

describe("la barra superior", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    timerState.run.value = null;
    timerState.elapsedSeconds.value = 0;
    syncMock.mockClear();
    routeState.name = undefined;
    routeState.path = "/dashboard";
    routeState.fullPath = "/dashboard";
  });

  it("el botón de colapso se llama por la acción, no por la región", async () => {
    renderTopbar();

    const toggle = screen.getByTestId("sidebar-toggle");
    expect(toggle.getAttribute("aria-label")).toBe("Contraer el panel lateral");

    await fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-label")).toBe("Expandir el panel lateral");
  });

  it("el botón de tema lleva el nombre de la acción que hace", () => {
    renderTopbar();

    expect(screen.getByTestId("topbar-theme").getAttribute("aria-label")).toBe(
      "Usar tema oscuro",
    );
  });

  it("el botón de tema extiende su área de toque más allá de los 32 px dibujados", () => {
    renderTopbar();

    const theme = screen.getByTestId("topbar-theme");
    // The drawn control is 32 px (size-8) and the hit area reaches 44 px.
    expect(theme.className).toContain("size-8");
    expect(theme.className).toContain("after:absolute");
    expect(theme.className).toContain("after:inset-[-6px]");
  });
});

/**
 * The identity of the page (T8, F1, F2).
 *
 * The bar says which screen it is on, and it reads it from the route: a
 * view that set the title by hand would be a second source of truth for a
 * name the route table already has.
 */
describe("la identidad de la página en la barra", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    timerState.run.value = null;
    syncMock.mockClear();
  });

  it("dice la pantalla de /tasks", () => {
    renderTopbarOn("tasks", "/tasks");

    expect(screen.getByTestId("topbar-title").textContent).toBe("Tareas");
  });

  it("dice la pantalla de /dashboard", () => {
    renderTopbarOn("dashboard", "/dashboard");

    expect(screen.getByTestId("topbar-title").textContent).toBe("Panel");
  });

  it("dice la pantalla de /tasks-config", () => {
    renderTopbarOn("tasks-config", "/tasks-config");

    expect(screen.getByTestId("topbar-title").textContent).toBe(
      "Configuración de tareas",
    );
  });

  it("dice la pantalla de cada ruta del shell, sin filtrar la clave", () => {
    for (const route of shellRoutes) {
      cleanup();
      renderTopbarOn(String(route.name), route.path);

      const title = screen.getByTestId("topbar-title").textContent ?? "";
      expect(title, `la ruta ${route.path} no tiene título`).not.toBe("");
      expect(title, `la ruta ${route.path} filtra la clave`).not.toContain(
        "nav.",
      );
    }
  });
});

/**
 * The timer pill (T8, F16).
 *
 * The bar says what is running. The state comes from `useTimer`, the same
 * composable the timer bar reads, and the clock from the domain: the pill
 * does not carry a second timer.
 */
describe("el timer en la barra", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    syncMock.mockClear();
    timerState.run.value = null;
    timerState.elapsedSeconds.value = 0;
  });

  it("muestra el timer que está corriendo, con su estado", () => {
    timerState.run.value = {
      id: "run-1",
      title: "Auditoría web",
      taskId: null,
      clientId: null,
      typeId: null,
      categoryId: null,
      start: new Date("2026-02-14T10:00:00Z"),
      end: null,
      durationSeconds: null,
      origin: "manual",
      lastHeartbeat: null,
    } satisfies TimerRun;
    timerState.elapsedSeconds.value = 125;

    renderTopbarOn("tasks", "/tasks");

    const pill = screen.getByTestId("topbar-timer");
    expect(pill.getAttribute("data-state")).toBe("running");
    expect(pill.textContent).toContain("Auditoría web");
    expect(screen.getByTestId("topbar-timer-clock").textContent).toBe("2m 05s");
  });

  it("no muestra nada cuando no hay timer corriendo", () => {
    renderTopbarOn("tasks", "/tasks");

    expect(screen.queryByTestId("topbar-timer")).toBeNull();
  });

  it("lee el estado del servidor al montar la barra", () => {
    renderTopbarOn("tasks", "/tasks");

    expect(syncMock).toHaveBeenCalledTimes(1);
  });
});
