import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it } from "vitest";
import AppLogomark from "~/ui/molecules/app-logomark.vue";

/**
 * La marca de la app (T17, S1): un solo SVG real, del tamaño que pide quien
 * lo usa y decorativo cuando acompaña al nombre del producto.
 */
describe("la marca de la app", () => {
  afterEach(cleanup);

  it("dibuja un <svg> del tamaño pedido", () => {
    const { container } = render(AppLogomark, { props: { size: 28 } });

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute("width")).toBe("28");
    expect(svg!.getAttribute("height")).toBe("28");
    expect(svg!.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("es aria-hidden cuando es decorativa", () => {
    render(AppLogomark);

    const svg = screen.getByTestId("app-logomark");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("role")).toBeNull();
  });

  it("se anuncia cuando no es decorativa", () => {
    render(AppLogomark, {
      props: { decorative: false, label: "CRM-HOME" },
    });

    const svg = screen.getByRole("img", { name: "CRM-HOME" });
    expect(svg.getAttribute("aria-hidden")).toBeNull();
  });

  it("toma el color de los tokens y no de un hex fijo", () => {
    const { container } = render(AppLogomark);

    const svg = container.querySelector("svg")!;
    expect(svg.innerHTML).toContain("currentColor");
    expect(svg.innerHTML).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
