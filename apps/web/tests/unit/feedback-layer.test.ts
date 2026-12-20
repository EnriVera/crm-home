import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The feedback layer of the app (T6, F49).
 *
 * `app.vue` mounted a Toaster and nothing ever called it: every create,
 * update and delete happened in silence, and the only way to know that
 * something worked was to read the screen again. The layer is one
 * composable so the views have a single seam and the toast library stays
 * behind it.
 */

const { successMock, errorMock, announceMock } = await vi.hoisted(() => ({
  successMock: vi.fn(() => "id-success"),
  errorMock: vi.fn(() => "id-error"),
  announceMock: vi.fn(),
}));

vi.mock("vue-sonner", () => ({
  toast: { success: successMock, error: errorMock },
}));

vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
}));

import { useToast } from "~/composables/use-toast";

describe("la capa de feedback", () => {
  beforeEach(() => {
    successMock.mockClear();
    errorMock.mockClear();
    announceMock.mockClear();
  });

  it("anuncia un éxito sin acción", () => {
    useToast().success("Tarea creada");

    expect(successMock).toHaveBeenCalledTimes(1);
    expect(successMock).toHaveBeenCalledWith("Tarea creada");
  });

  /**
   * A toast that carries an action (an undo) has to stay on screen long
   * enough to be reachable: the default of the library is 4 s, which is
   * the time of a blink for someone who is reading what just happened.
   */
  it("un éxito con acción lleva la acción y dura más que el aviso plano", () => {
    const onClick = vi.fn();

    useToast().success("Tarea eliminada", { label: "Deshacer", onClick });

    const [message, options] = successMock.mock.calls[0] as unknown as [
      string,
      { action: { label: string; onClick: () => void }; duration: number },
    ];
    expect(message).toBe("Tarea eliminada");
    expect(options.action.label).toBe("Deshacer");
    expect(options.action.onClick).toBe(onClick);
    expect(options.duration).toBeGreaterThanOrEqual(8000);
  });

  it("anuncia un error", () => {
    useToast().error("No pudimos mover la tarea.");

    expect(errorMock).toHaveBeenCalledTimes(1);
    expect(errorMock).toHaveBeenCalledWith("No pudimos mover la tarea.");
    // An error never carries an action: nothing to undo in a failure.
    expect(successMock).not.toHaveBeenCalled();
  });

  /**
   * One channel per message: a toast announces itself (the container of
   * the Toaster is already an `aria-live` region), so this seam must not
   * write to the live region of T5 as well. What has no toast and no
   * channel (an inline error of an open drawer) calls `announce` from the
   * view instead.
   */
  it("no escribe en la región viva: el toast ya se anuncia solo", () => {
    const { success, error } = useToast();

    success("Tarea creada");
    error("No pudimos mover la tarea.");

    expect(announceMock).not.toHaveBeenCalled();
  });

  /**
   * The container of the Toaster is the region a screen reader announces
   * (the library puts `aria-live="polite"` on it) and its accessible name
   * defaults to the English "Notifications" in a Spanish-only product.
   */
  it("el Toaster de app.vue se anuncia en español", () => {
    const source = readFileSync(resolve(process.cwd(), "app/app.vue"), "utf8");

    expect(source).toContain("container-aria-label");
    expect(source).toContain("feedback.containerLabel");
  });
});
