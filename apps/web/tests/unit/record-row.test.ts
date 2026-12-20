import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import RecordRow from "~/ui/molecules/record-row.vue";

/**
 * The row of the shared vocabulary (T9, S1).
 *
 * The contract of a row is written once, in the component: the hover, the
 * focus and the spacing. A view that draws a row must not repeat them, so
 * the assertions below read the classes of the component itself and not
 * the markup of a view.
 */
const Row = defineComponent({
  props: { columns: { type: String, default: undefined } },
  setup(props) {
    return () =>
      h(
        RecordRow,
        { columns: props.columns },
        { default: () => h("p", "Factura #1046") },
      );
  },
});

describe("record-row", () => {
  afterEach(cleanup);

  it("paints the hover of the row", () => {
    render(Row);

    expect(screen.getByTestId("record-row").className).toContain("hover:bg-zone");
  });

  it("lights up when something inside it takes the focus", () => {
    render(Row);

    expect(screen.getByTestId("record-row").className).toContain(
      "focus-within:bg-zone",
    );
  });

  it("owns the spacing of the row", () => {
    render(Row);

    const row = screen.getByTestId("record-row");
    expect(row.className).toContain("px-4");
    expect(row.className).toContain("py-2");
  });

  it("renders what the view puts in it", () => {
    render(Row);

    expect(screen.getByTestId("record-row").textContent).toContain(
      "Factura #1046",
    );
  });

  it("is a flex row when the view does not ask for columns", () => {
    render(Row);

    const row = screen.getByTestId("record-row");
    expect(row.className).toContain("flex");
    expect(row.className).toContain("justify-between");
  });

  it("is a grid of the columns of the view when it asks for them", () => {
    render(Row, { props: { columns: "grid-cols-[6rem_1fr]" } });

    const row = screen.getByTestId("record-row");
    expect(row.className).toContain("grid");
    expect(row.className).toContain("grid-cols-[6rem_1fr]");
    expect(row.className).not.toContain("flex");
  });

  it("marks the selected row with the selected background", () => {
    render(Row, { props: { selected: true } });

    expect(screen.getByTestId("record-row").className).toContain("bg-selected");
  });
});
