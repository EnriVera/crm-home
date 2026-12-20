import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { nextTick } from "vue";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import KanbanBoard from "~/ui/organisms/kanban-board.vue";
import DragList from "~/shared/vendor/dnd/DragList.vue";
import { tasksByColumn, type Task, type TaskColumn } from "~/domain/task/entities";

const { announceMock } = await vi.hoisted(() => ({ announceMock: vi.fn() }));

// The board announces a keyboard move in the live region of the app (the
// one of T5): the test asserts what it says, not the DOM of the region.
vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
}));

/**
 * The board of /tasks (design audit 003, S6, S7 and S12).
 *
 * The three findings of the board:
 * - S6: an empty board had ~130 px of dead space between the column
 *   headers and the drop zones, because the drop list reserved the
 *   height of a full board (`min-h-32`) and the empty hint hung UNDER
 *   it. The empty hint now lives inside the drop zone: the drop zone of
 *   an empty column IS the dashed box.
 * - S7: the columns stopped at two thirds of the width and the right
 *   third was dead. The columns now share the width of the board, one
 *   share each, with a floor so a card never gets too narrow to read.
 * - S12: on a phone the columns were cut mid-word with nothing saying
 *   that they continue. The board scrolls sideways, snaps column by
 *   column and fades the edge that has more board.
 */

const MESSAGES: Record<string, string> = {
  "tasks.emptyColumn": "Arrastrá una tarea acá",
  "tasks.addInColumn": "Agregar tarea en {name}",
  "tasks.keyboard.moved": "{title} ahora está en {column}, posición {position} de {total}",
  "tasks.keyboard.edge": "{title} ya está en el límite del tablero",
  "shortcuts.kanban.up": "Subir la tarjeta dentro de la columna",
  "shortcuts.kanban.down": "Bajar la tarjeta dentro de la columna",
  "shortcuts.kanban.left": "Mover la tarjeta a la columna de la izquierda",
  "shortcuts.kanban.right": "Mover la tarjeta a la columna de la derecha",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string, params?: Record<string, unknown>) => {
    let value = MESSAGES[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        value = value.replace(`{${k}}`, String(v));
      }
    }
    return value;
  },
}));

function task(id: string, stateId: string, order: number): Task {
  return {
    id,
    title: `Tarea ${id}`,
    description: null,
    stateId,
    typeId: null,
    categoryId: null,
    clientId: null,
    kanbanOrder: order,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const columns: TaskColumn[] = [
  { id: "s1", name: "Pendiente", order: 1 },
  { id: "s2", name: "En progreso", order: 2 },
];

function renderBoard(tasks: Task[]) {
  return render(KanbanBoard, {
    props: {
      columns,
      board: tasksByColumn(tasks, columns),
      clientNameById: new Map(),
      categoryNameById: new Map(),
    },
  });
}

/** The source of the component: the geometry that a unit test cannot measure. */
function source(): string {
  return readFileSync(
    resolve(process.cwd(), "app/ui/organisms/kanban-board.vue"),
    "utf8",
  );
}

/** A keydown on the element, the way a focused card receives it. */
function pressOn(element: Element, key: string) {
  element.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

describe("el tablero de tareas", () => {
  beforeEach(() => announceMock.mockClear());
  afterEach(cleanup);

  it("muestra una columna por estado con su contador", () => {
    renderBoard([task("a", "s1", 1), task("b", "s1", 2), task("c", "s2", 1)]);

    expect(screen.getByTestId("kanban-column-s1")).toBeDefined();
    expect(screen.getByTestId("kanban-column-s2")).toBeDefined();
    const counts = screen.getAllByTestId("kanban-count");
    expect(counts[0]!.textContent).toBe("2");
    expect(counts[1]!.textContent).toBe("1");
  });

  it("resuelve el cliente y la categoría en las tarjetas", () => {
    const tasks = [task("a", "s1", 1)];
    tasks[0]!.clientId = "c1";
    tasks[0]!.categoryId = "k1";
    render(KanbanBoard, {
      props: {
        columns,
        board: tasksByColumn(tasks, columns),
        clientNameById: new Map(Object.entries({ c1: "Acme Studio" })),
        categoryNameById: new Map(Object.entries({ k1: "Web" })),
      },
    });

    const card = screen.getByTestId("task-card");
    expect(card.textContent).toContain("Acme Studio");
    expect(screen.getByTestId("task-card-category").textContent).toBe("Web");
  });

  it("emite add con el id de la columna cuando se toca su botón", async () => {
    const { emitted } = renderBoard([]);

    screen.getByTestId("kanban-add-s2").click();

    await waitFor(() => expect(emitted().add).toEqual([["s2"]]));
  });

  it("emite open con el id de la tarjeta cuando se toca una tarjeta", async () => {
    const { emitted } = renderBoard([task("a", "s1", 1)]);

    screen.getByTestId("task-card").click();

    await waitFor(() => expect(emitted().open).toEqual([["a"]]));
  });

  describe("S6: la columna vacía no deja espacio muerto", () => {
    it("el aviso de la columna vacía vive con la zona de drop, no debajo", () => {
      renderBoard([]);

      const drop = screen.getByTestId("kanban-drop-s1");
      const hint = screen.getByTestId("kanban-empty-s1");

      // El aviso y la zona de drop comparten la misma celda: el aviso no
      // cuelga del encabezado de la columna.
      expect(hint.parentElement).toBe(drop.parentElement);
      expect(hint.parentElement?.getAttribute("data-state-id")).toBeNull();
    });

    it("la zona de drop de una columna vacía es la caja punteada", () => {
      renderBoard([]);

      const drop = screen.getByTestId("kanban-drop-s1");

      expect(drop.className).toContain("border-dashed");
      expect(screen.getByTestId("kanban-empty-s1").textContent).toBe(
        "Arrastrá una tarea acá",
      );
    });

    it("la celda apila la zona de drop y el aviso en el mismo lugar", () => {
      // La superposición es lo que borra el espacio muerto: el aviso se
      // pinta sobre la lista de drop, en la misma celda de la grilla.
      expect(source()).toContain("grid-area: 1 / 1");
      expect(source()).toContain(".board-cell > *");
    });
  });

  describe("S7: las columnas comparten el ancho del tablero", () => {
    it("cada columna toma una parte igual del ancho disponible", () => {
      renderBoard([]);

      const column = screen.getByTestId("kanban-column-s1");

      expect(column.className).toContain("lg:flex-1");
      // El piso: una tarjeta más angosta que esto no se lee.
      expect(column.className).toContain("lg:min-w-[14rem]");
    });
  });

  describe("F4: el tablero se maneja con el teclado", () => {
    it("cada tarjeta se alcanza con Tab", () => {
      renderBoard([task("a", "s1", 1), task("b", "s2", 1)]);

      const cards = screen.getAllByTestId("task-card");

      expect(cards).toHaveLength(2);
      for (const card of cards) {
        expect(card.tagName).toBe("BUTTON");
        expect(card.getAttribute("tabindex")).not.toBe("-1");
      }
    });

    it("mueve la tarjeta a la columna de la derecha y lo anuncia", async () => {
      const { emitted } = renderBoard([task("a", "s1", 1), task("b", "s2", 1)]);

      pressOn(screen.getAllByTestId("task-card")[0]!, "ArrowRight");
      await nextTick();

      expect(emitted().move).toEqual([
        [
          {
            id: "a",
            targetStateId: "s2",
            index: 0,
            columnTasks: [expect.objectContaining({ id: "b" })],
          },
        ],
      ]);
      expect(announceMock).toHaveBeenCalledWith(
        "Tarea a ahora está en En progreso, posición 1 de 2",
      );
    });

    it("mueve la tarjeta a la columna de la izquierda", async () => {
      const { emitted } = renderBoard([task("a", "s1", 1), task("b", "s2", 1)]);

      pressOn(screen.getAllByTestId("task-card")[1]!, "ArrowLeft");
      await nextTick();

      expect(emitted().move).toEqual([
        [
          expect.objectContaining({
            id: "b",
            targetStateId: "s1",
            // The card keeps the index it had, clamped to what the
            // target column holds: it was the first of its column.
            index: 0,
          }),
        ],
      ]);
    });

    it("reordena la tarjeta dentro de la columna", async () => {
      const { emitted } = renderBoard([
        task("a", "s1", 1),
        task("b", "s1", 2),
        task("c", "s1", 3),
      ]);

      pressOn(screen.getAllByTestId("task-card")[1]!, "ArrowUp");
      await nextTick();

      expect(emitted().move).toEqual([
        [
          {
            id: "b",
            targetStateId: "s1",
            index: 0,
            columnTasks: [
              expect.objectContaining({ id: "a" }),
              expect.objectContaining({ id: "c" }),
            ],
          },
        ],
      ]);
      expect(announceMock).toHaveBeenCalledWith(
        "Tarea b ahora está en Pendiente, posición 1 de 3",
      );
    });

    it("no mueve nada cuando la tarjeta ya está en el límite", async () => {
      const { emitted } = renderBoard([task("a", "s1", 1)]);

      pressOn(screen.getAllByTestId("task-card")[0]!, "ArrowUp");
      pressOn(screen.getAllByTestId("task-card")[0]!, "ArrowLeft");
      await nextTick();

      expect(emitted().move).toBeUndefined();
      expect(announceMock).toHaveBeenCalledWith(
        "Tarea a ya está en el límite del tablero",
      );
    });

    it("ignora las flechas que no llegan desde una tarjeta", async () => {
      const { emitted } = renderBoard([task("a", "s1", 1)]);

      pressOn(screen.getByTestId("kanban-column-s1"), "ArrowRight");
      await nextTick();

      expect(emitted().move).toBeUndefined();
      expect(announceMock).not.toHaveBeenCalled();
    });
  });

  describe("S12: en el teléfono se ve que las columnas siguen", () => {
    it("el tablero se desplaza de lado y encaja columna por columna", () => {
      renderBoard([]);

      const board = screen.getByTestId("kanban-board");

      expect(board.className).toContain("overflow-x-auto");
      expect(board.className).toContain("snap-x");
    });

    it("el borde que tiene más tablero se desvanece", async () => {
      renderBoard([]);

      const board = screen.getByTestId("kanban-board");
      Object.defineProperty(board, "scrollWidth", {
        value: 900,
        configurable: true,
      });
      Object.defineProperty(board, "clientWidth", {
        value: 390,
        configurable: true,
      });

      await fireEvent.scroll(board);

      expect(board.className).toContain("board-fade-right");
      // El desvanecido lo pinta el borde con una máscara, no un color propio.
      expect(source()).toContain("mask-image");
      expect(source()).toContain(".board-fade-right");
    });
  });

  /**
   * F17 (T10, S1): the board is flat.
   *
   * The column was a box and the card inside it was another box: the
   * board read as boxes inside boxes. The column is a lane now, the card
   * is a row with a hairline and the only thing with elevation is the card
   * that is being dragged.
   */
  describe("F17: el tablero es plano", () => {
    it("la tarjeta es una fila con una línea, no una caja", () => {
      const css = source();

      // The card keeps its own box because it is also a card in the list
      // of /tasks: the board is the one that takes the box away from it.
      expect(css).toContain(':deep([data-testid="task-card"]');
      expect(css).toContain("border-bottom: 1px solid var(--rule)");
      expect(css).toContain("box-shadow: none");
      expect(css).toContain("border-radius: 0");
    });

    it("las filas de la columna se tocan: no hay caja dentro de caja", () => {
      renderBoard([task("a", "s1", 1), task("b", "s1", 2)]);

      const drop = screen.getByTestId("kanban-drop-s1");

      // The rows of a lane are contiguous: the hairline between them is
      // the line of the lane.
      expect(drop.className).toContain("gap-0");
      expect(drop.className).not.toContain("gap-3");
      expect(drop.className).not.toContain("rounded-");
    });

    it("la única elevación es la tarjeta que se arrastra", () => {
      const css = source();

      expect(css).toContain(".sortable-drag");
      expect(css).toContain("box-shadow: var(--shadow-elevation)");
      // The flat rule leaves the dragged card alone.
      expect(css).toContain(":not(.sortable-drag)");
    });

    /**
     * The drag path survives the flattening: the drag and the keyboard
     * emit the same `move`, with the same payload.
     */
    it("el arrastre emite el mismo move que el teclado", async () => {
      const wrapper = mount(KanbanBoard, {
        props: {
          columns,
          board: tasksByColumn([task("a", "s1", 1), task("b", "s2", 1)], columns),
          clientNameById: new Map(),
          categoryNameById: new Map(),
        },
      });

      const item = document.createElement("div");
      item.setAttribute("data-task-id", "a");
      const column = document.createElement("div");
      column.setAttribute("data-state-id", "s2");

      wrapper.findComponent(DragList).vm.$emit("end", {
        item,
        from: column,
        to: column,
        newIndex: 0,
      });
      await nextTick();

      expect(wrapper.emitted("move")).toEqual([
        [
          {
            id: "a",
            targetStateId: "s2",
            index: 0,
            columnTasks: [expect.objectContaining({ id: "b" })],
          },
        ],
      ]);

      wrapper.unmount();
    });
  });
});
