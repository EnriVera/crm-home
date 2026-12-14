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
}

export interface TaskStateRow {
 id: string;
 userId: string;
 name: string;
 order: number;
 color: DataColor | null;
 createdAt: Date;
 deletedAt: Date | null;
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
}

export interface TaskStatePatch {
 name?: string;
 order?: number;
 color?: DataColor | null;
}

/** Parámetros para mover una task entre columnas / posiciones kanban. */
export interface MoveTaskParams {
 taskId: string;
 targetStateId: string;
 prevTaskId?: string;
 nextTaskId?: string;
}
