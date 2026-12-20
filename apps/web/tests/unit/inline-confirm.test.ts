import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, describe, expect, it } from "vitest";
import InlineConfirm from "~/ui/molecules/inline-confirm.vue";

/**
 * The inline confirmation of a destructive action (T6, F51 and F52).
 *
 * The component is the pattern the app already uses for a delete, so its
 * contract matters twice: the caller only hears about the explicit yes,
 * and the yes has to LOOK destructive. Painted with the brand accent it
 * reads as the safe primary action of the screen, which is the finding
 * F52 of the audit.
 */

const props = {
  question: "¿Eliminar esta tarea?",
  confirmLabel: "Sí, eliminar",
  cancelLabel: "Cancelar",
};

describe("la confirmación en línea", () => {
  afterEach(cleanup);

  it("muestra la pregunta y las dos acciones", () => {
    render(InlineConfirm, { props });

    expect(screen.getByTestId("inline-confirm").textContent).toContain(
      "¿Eliminar esta tarea?",
    );
    expect(screen.getByTestId("inline-confirm-yes").textContent).toBe(
      "Sí, eliminar",
    );
    expect(
      screen.getByTestId("inline-confirm-no").getAttribute("aria-label"),
    ).toBe("Cancelar");
  });

  it("emite confirm sólo con el sí explícito", async () => {
    const { emitted } = render(InlineConfirm, { props });

    await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

    await waitFor(() => expect(emitted().confirm).toHaveLength(1));
    expect(emitted().cancel).toBeUndefined();
  });

  it("emite cancel y nunca confirm con la acción neutral", async () => {
    const { emitted } = render(InlineConfirm, { props });

    await fireEvent.click(screen.getByTestId("inline-confirm-no"));

    await waitFor(() => expect(emitted().cancel).toHaveLength(1));
    expect(emitted().confirm).toBeUndefined();
  });

  /**
   * F52: the accent is green in every palette (D1), so the destructive
   * button of the product was painted exactly like the safe primary one.
   * The destructive token is the error one, the same pair the delete
   * confirmation of the client drawer already paints with.
   */
  it("pinta la acción destructiva con el token de error y no con el acento", () => {
    render(InlineConfirm, { props });

    const yes = screen.getByTestId("inline-confirm-yes");

    expect(yes.className).toContain("bg-error");
    expect(yes.className).toContain("text-error-foreground");
    expect(yes.className).not.toContain("bg-primary");
    expect(yes.className).not.toContain("text-primary-foreground");
  });

  it("deja el cancelar como la acción visualmente secundaria", () => {
    render(InlineConfirm, { props });

    const no = screen.getByTestId("inline-confirm-no");

    // No solid fill of any kind: the neutral action stays quiet.
    expect(no.className).not.toMatch(/bg-(primary|error)/);
    expect(no.className).toContain("text-text-secondary");
  });
});
