/**
 * Tipos de dominio compartidos por puertos (TaskRepository, etc.) y los futuros
 * adapters (kysely en WU5). Son la traducción "amigable" de `DatabaseSchema`:
 * nombres sin prefijos, `Date` en lugar de strings ISO.
 *
 * El adapter kysely (WU5) implementará la conversión `Database row → Domain row`
 * en el borde de infraestructura; dominio y aplicación nunca tocan `DatabaseSchema`.
 */

/**
 * Color de dato — NO es un hex: es un token del design system
 * (PRD-v4 §11.3) que el frontend resuelve a `var(--color-data-*)`.
 * `null` = sin color definido.
 */
export type DataColor =
 | "data-blue"
 | "data-green"
 | "data-pink"
 | "data-cyan"
 | "data-amber"
 | "data-purple"
 | "data-red"
 | "data-gray";

/**
 * What a task state MEANS to the product (migración `014`, S2).
 *
 * The NAME of the column belongs to the user ("Listo", "Hecho"); the
 * CATEGORY belongs to the product. Two users can both have a state called
 * "Listo" and the product still knows that one of them is `completed`.
 *
 * The set is closed and it is the database that keeps it closed (el CHECK
 * `tast_category_check`).
 */
export type TaskStateCategory =
 | "backlog"
 | "unstarted"
 | "started"
 | "completed"
 | "canceled";

export interface TaskRow {
 id: string;
 userId: string;
 title: string;
 description: string | null;
 clientId: string | null;
 /**
  * The type of the task. `null` = the task has no type (PRD-v5 §12.1-3:
  * the type is optional, so quick capture is not blocked by it).
  */
 typeId: string | null;
 categoryId: string | null;
 stateId: string;
 kanbanOrder: number;
 /** Vencimiento (TIMESTAMPTZ). `null` = la task no vence. */
 dueDate: Date | null;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
 // ─── Campos lineales (migración `014`) ──────────────────────────────────
 //
 // Son OPCIONALES en la fila de dominio porque la misma fila es la que se
 // construye para insertar: una task que nace sin ellos es una task sin
 // ellos (las columnas son nullable o tienen DEFAULT). Una task que viene
 // de la base siempre los trae.
 //
 // El vector de búsqueda (`task_search`) NO está aquí a propósito: es una
 // columna GENERATED que calcula Postgres y rechaza cualquier escritura.
 // Ponerlo en el dominio le daría a un caller un campo que no puede
 // escribir de verdad.
 /** The project the task belongs to. `null` = the task has no project. */
 projectId?: string | null;
 /** The number of the task inside its project. `null` = not assigned yet. */
 number?: number | null;
 /** The identifier of the task, e.g. `ACME-7`. `null` = not assigned yet. */
 identifier?: string | null;
 /** 0 = no priority. The column is NOT NULL with DEFAULT 0. */
 priority?: number;
 /**
  * The estimate in hours. NUMERIC(6,2) arrives from pg as a string (the
  * same treatment the money of the repository gets). `null` = no estimate.
  */
 estimate?: string | null;
 /** The parent task. `null` = the task has no parent. */
 parentId?: string | null;
 /** The planned start, `YYYY-MM-DD` (the column is a Postgres DATE). */
 startDate?: string | null;
 /** When the work started. `null` = it has not started. */
 startedAt?: Date | null;
 /** When the work finished. `null` = it is not completed. */
 completedAt?: Date | null;
 /** When the task was canceled. `null` = it was not canceled. */
 canceledAt?: Date | null;
 /** When the task was archived. `null` = it is not archived. */
 archivedAt?: Date | null;
 /** `null` = the product does not know whether the task is billable. */
 billable?: boolean | null;
 /** The rate of the task. NUMERIC(19,4) as a string (it is money). */
 hourlyRate?: string | null;
}

export interface TaskStateRow {
 id: string;
 userId: string;
 name: string;
 order: number;
 color: DataColor | null;
 /**
  * What the column means to the product (migración `014`). `undefined` =
  * the state was built without a category: the database puts its own
  * (`unstarted`, el DEFAULT de la columna).
  */
 category?: TaskStateCategory;
 createdAt: Date;
 deletedAt: Date | null;
}

/**
 * The settings of the tasks of a user (the table `task_settings` de la
 * migración `014`): one row per user, holding the key and the counter of
 * the identifiers of the tasks that belong to no project.
 */
export interface TaskSettingsRow {
 userId: string;
 /** The key of the identifiers of the tasks of no project (`CRM`). */
 taskKey: string;
 /** The next number this user hands to a task identifier. */
 nextTaskNumber: number;
 /** The scale of the estimates (e.g. `hours`). `null` = not defined. */
 estimateScale: string | null;
 /** How many days a task stays active before it is archived. */
 autoArchiveDays: number;
}

export interface ClientRow {
 id: string;
 userId: string;
 name: string;
 email: string | null;
 areaPhone: string | null;
 phone: string | null;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

/**
 * The lifecycle of a project (PRD-v5 §8.1).
 *
 * `canceled` is the state `archive` sets: the project is not in play any
 * more but it keeps its tasks, its identifier history and its key.
 */
export type ProjectStatus =
 | "planned"
 | "active"
 | "paused"
 | "completed"
 | "canceled";

export interface ProjectRow {
 id: string;
 userId: string;
 name: string;
 /** 2 to 5 uppercase letters: the prefix of `<KEY>-<n>` (D-v5-6). */
 key: string;
 description: string | null;
 clientId: string | null;
 status: ProjectStatus;
 /** `YYYY-MM-DD` (the column is a Postgres DATE). */
 startDate: string | null;
 /** `YYYY-MM-DD` (the column is a Postgres DATE). */
 targetDate: string | null;
 /** Token of the design system (data-blue…data-gray). `null` = no colour. */
 color: DataColor | null;
 /** Name of a vendored Keyline icon. `null` = no icon. */
 icon: string | null;
 /** NUMERIC(19,4) as a string. `null` = the project has no rate of its own. */
 hourlyRate: string | null;
 /** Fractional manual order. */
 order: number;
 /** The next number this project hands to a task identifier (D-v5-6). */
 nextNumber: number;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

export interface IncomeRow {
 id: string;
 userId: string;
 accountId: string;
 amount: string; // NUMERIC(19,4) → string decimal-safe (no perder precisión con floats)
 currencyId: string;
 description: string | null;
 category: string | null;
 /** Cliente del movimiento (migración 015). NULL = sin cliente. */
 clientId: string | null;
 /** YYYY-MM-DD (string de Postgres DATE). */
 date: string;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

export interface ExpenseRow {
 id: string;
 userId: string;
 accountId: string;
 amount: string;
 currencyId: string;
 description: string | null;
 category: string | null;
 /** Cliente del movimiento (migración 015). NULL = sin cliente. */
 clientId: string | null;
 date: string;
 receiptUrl: string | null;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

export interface TransferRow {
 id: string;
 userId: string;
 fromAccountId: string;
 toAccountId: string;
 amount: string;
 currencyId: string;
 description: string | null;
 date: string;
 createdAt: Date;
 deletedAt: Date | null;
}

export type ScheduleFrequency = "daily" | "weekly" | "monthly" | "yearly";

export interface ScheduleRow {
 id: string;
 userId: string;
 name: string;
 accountId: string;
 amount: string;
 currencyId: string;
 frequency: ScheduleFrequency;
 nextRunDate: string;
 isActive: boolean;
 description: string | null;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

export interface TypeRow {
 id: string;
 userId: string;
 name: string;
 module: string;
 color: DataColor | null;
 createdAt: Date;
 deletedAt: Date | null;
}

export interface CategoryRow {
 id: string;
 userId: string;
 name: string;
 typeId: string;
 color: DataColor | null;
 createdAt: Date;
 deletedAt: Date | null;
}

export interface AttachmentRow {
 id: string;
 userId: string;
 s3Id: string;
 title: string;
 format: string;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

export interface TypeCategoriesClientRow {
 id: string;
 userId: string;
 typeId: string;
 categoryId: string;
 clientId: string | null;
 createdAt: Date;
 updatedAt: Date;
 deletedAt: Date | null;
}

/** Patch parcial para actualizar una task. Todos los campos son opcionales. */
export interface TaskPatch {
 title?: string;
 description?: string | null;
 clientId?: string | null;
 /**
  * The new type of the task. `null` clears it (the task ends up without a
  * type, PRD-v5 §12.1-3); `undefined` leaves the current type alone.
  */
 typeId?: string | null;
 categoryId?: string | null;
 stateId?: string;
 dueDate?: Date | null;
 // ─── Campos lineales (migración `014`) ──────────────────────────────────
 //
 // `undefined` = no tocar el campo. `null` = vaciarlo (o ponerlo en NULL).
 /** The project the task belongs to. `null` = the task has no project. */
 projectId?: string | null;
 /** The number of the task inside its project. */
 number?: number | null;
 /** The identifier of the task, e.g. `ACME-7`. */
 identifier?: string | null;
 /** 0 = no priority. */
 priority?: number;
 /** The estimate in hours, NUMERIC(6,2) as a string. */
 estimate?: string | null;
 /** The parent task. `null` = the task has no parent. */
 parentId?: string | null;
 /** The planned start, `YYYY-MM-DD`. */
 startDate?: string | null;
 startedAt?: Date | null;
 completedAt?: Date | null;
 canceledAt?: Date | null;
 archivedAt?: Date | null;
 billable?: boolean | null;
 /** The rate of the task, NUMERIC(19,4) as a string (it is money). */
 hourlyRate?: string | null;
}

export interface TaskStatePatch {
 name?: string;
 order?: number;
 color?: DataColor | null;
 /** What the column means to the product (migración `014`). */
 category?: TaskStateCategory;
}

/** Parámetros para mover una task entre columnas / posiciones kanban. */
export interface MoveTaskParams {
 taskId: string;
 targetStateId: string;
 prevTaskId?: string;
 nextTaskId?: string;
}
