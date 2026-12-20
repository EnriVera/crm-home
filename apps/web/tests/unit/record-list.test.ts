import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import RecordList from "~/ui/molecules/record-list.vue";
import RecordRow from "~/ui/molecules/record-row.vue";

/**
 * The list of the shared vocabulary (T9, S1).
 *
 * The list owns the frame of a table of records: the border, the surface
 * and the hairline between the rows. The header of the columns is the one
 * thing the view fills, because the titles and their alignment belong to
 * each list.
 */
const List = defineComponent({
  props: { columns: { type: String, default: undefined } },
  setup(props) {
    return () =>
      h(
        RecordList,
        { columns: props.columns },
        {
          default: () => h(RecordRow, null, { default: () => h("span", "Fila") }),
          header: () => h("span", "Fecha"),
        },
      );
  },
});

describe("record-list", () => {
  afterEach(cleanup);

  it("draws the frame of the list once", () => {
    render(List);

    const list = screen.getByTestId("record-list");
    expect(list.className).toContain("border-rule");
    expect(list.className).toContain("bg-surface");
    expect(list.querySelector("ul")).not.toBeNull();
  });

  it("renders the rows inside the list", () => {
    render(List);

    expect(screen.getByTestId("record-list").textContent).toContain("Fila");
    expect(screen.getByTestId("record-row")).toBeDefined();
  });

  it("renders the header of the columns the view fills", () => {
    render(List);

    const header = screen.getByTestId("record-list-header");
    expect(header.textContent).toContain("Fecha");
    expect(header.className).toContain("border-b");
  });

  it("puts the header in the same grid as the rows", () => {
    render(List, { props: { columns: "grid-cols-[6rem_1fr]" } });

    expect(screen.getByTestId("record-list-header").className).toContain(
      "grid-cols-[6rem_1fr]",
    );
  });

  it("does not draw a header when the view does not fill one", () => {
    const NoHeader = defineComponent({
      setup: () => () =>
        h(RecordList, null, { default: () => h(RecordRow) }),
    });

    render(NoHeader);

    expect(screen.queryByTestId("record-list-header")).toBeNull();
  });
});
