import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import KanbanBoard from "~/ui/organisms/kanban-board.vue";
import { tasksByColumn, type Task, type TaskColumn } from "~/domain/task/entities";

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

describe("el tablero de tareas", () => {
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
});
