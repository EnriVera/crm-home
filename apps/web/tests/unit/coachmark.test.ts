import { defineComponent, h } from "vue";
import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useCoachmark } from "~/composables/use-coachmark";

/**
 * The first-run coachmarks (F59, T15, S2).
 *
 * A coachmark teaches a control once and then gets out of the way: the
 * second visit is not a tutorial. The contract is the one the sidebar and
 * the theme already follow: the choice lives in the browser, survives a
 * reload, and a blocked storage never breaks the screen.
 */

const Host = defineComponent({
  props: { id: { type: String, default: "timer" } },
  setup(props) {
    const { visible, dismiss } = useCoachmark(props.id);
    return () =>
      h("div", [
        visible.value
          ? h("p", { "data-testid": "coachmark" }, "visible")
          : null,
        h("button", { "data-testid": "dismiss", onClick: dismiss }, "x"),
      ]);
  },
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("el coachmark de primera vez", () => {
  it("se muestra la primera vez que se entra", async () => {
    render(Host);

    expect(await screen.findByTestId("coachmark")).toBeDefined();
  });

  it("no se muestra después de descartarlo", async () => {
    render(Host);
    await screen.findByTestId("coachmark");

    await fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("coachmark")).toBeNull();
  });

  it("un coachmark descartado no vuelve en la visita siguiente", async () => {
    const first = render(Host);
    await screen.findByTestId("coachmark");
    await fireEvent.click(screen.getByTestId("dismiss"));
    first.unmount();

    render(Host);

    expect(screen.queryByTestId("coachmark")).toBeNull();
  });

  it("guarda el descarte en el almacenamiento del navegador", async () => {
    render(Host);
    await screen.findByTestId("coachmark");

    await fireEvent.click(screen.getByTestId("dismiss"));

    expect(localStorage.getItem("coachmark_timer_dismissed")).toBe("true");
  });

  it("un coachmark de otra superficie no comparte el descarte", async () => {
    render(Host, { props: { id: "timer" } });
    await screen.findByTestId("coachmark");
    await fireEvent.click(screen.getByTestId("dismiss"));
    cleanup();

    render(Host, { props: { id: "board" } });

    expect(await screen.findByTestId("coachmark")).toBeDefined();
  });

  it("se muestra cuando el almacenamiento no tiene nada guardado", async () => {
    localStorage.setItem("coachmark_timer_dismissed", "false");

    render(Host);

    expect(await screen.findByTestId("coachmark")).toBeDefined();
  });
});
