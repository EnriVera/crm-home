import type {
  MoveTaskParams,
  TaskPatch,
  TaskRow,
} from "../types";
import type { Transaction } from "./transaction";

/**
 * Puerto de dominio para tasks. Interface pura — sin imports de kysely/h3/nitro.
 *
 * `trx?` opcional en todos los métodos: cuando el composition root (WU6) arma
 * una unidad de trabajo multi-repo, lo pasa explícitamente; los use cases (WU4)
 * que tocan un solo repo lo omiten.
 *
 * Convenciones de orden kanban:
 * - `kanbanOrder` es `DOUBLE PRECISION` en DB; en dominio se ve como `number`.
 * - `moveTask` recibe referencias a los vecinos para que el adapter compute el
 *   midpoint. Si `prevTaskId` y `nextTaskId` son `undefined` ⇒ destino es inicio
 *   o fin de columna (el adapter decide según el caso).
 * - `rebalanceColumn` y `persistOrders` los invoca el caso de uso `moveTask`
 *   cuando detecta `KANBAN_GAP_REBALANCE_THRESHOLD` comprometido.
 *
 * Campos lineales (migración `014`): `TaskRow` y `TaskPatch` los llevan, así
 * que este puerto puede leerlos y escribirlos sin cambiar la forma de los
 * procedimientos: un cliente que no sabe de identificadores sigue hablando
 * con la misma API.
 */
export interface TaskRepository {
  findById(id: string, trx?: Transaction): Promise<TaskRow | undefined>;
  /**
   * Las tasks del usuario, opcionalmente filtradas por un término de
   * búsqueda.
   *
   * El `search` va TERCERO a propósito: el `trx` va segundo en todos los
   * puertos y poner el término delante rompería las implementaciones que ya
   * existen (el repositorio en memoria, el dummy del test de tipos del
   * puerto).
   *
   * El filtro lo aplica el repositorio, en la base: quien implementa el
   * puerto tiene que devolver SOLO las tasks que coinciden con el término.
   * Un término ausente (o vacío) devuelve todas.
   */
  listByUser(
    userId: string,
    trx?: Transaction,
    search?: string,
  ): Promise<TaskRow[]>;
  listByColumn(
    userId: string,
    stateId: string,
    trx?: Transaction,
  ): Promise<TaskRow[]>;
  insert(task: TaskRow, trx?: Transaction): Promise<void>;
  update(id: string, patch: TaskPatch, trx?: Transaction): Promise<void>;
  softDelete(id: string, trx?: Transaction): Promise<void>;
  moveTask(params: MoveTaskParams, trx?: Transaction): Promise<void>;
  rebalanceColumn(rows: TaskRow[], trx?: Transaction): Promise<void>;
  persistOrders(
    rows: Array<{ id: string; order: number }>,
    trx?: Transaction,
  ): Promise<void>;
}
