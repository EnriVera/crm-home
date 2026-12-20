/**
 * Mappers snake_case (DB) → camelCase (dominio).
 *
 * Cada adapter kysely implementa sus puertos usando estos helpers para evitar
 * duplicación de la conversión row → entity. El adapter queda como un thin
 * wrapper de SQL + delegate al mapper.
 *
 * Convenciones:
 * - `Generated<Date>` se mapea como `Date` (kysely resuelve por columna).
 * - `null` en DB se mapea a `null` o `undefined` según el contrato del port
 *   (ver el port concreto).
 */

import type {
  AttachmentRow,
  CategoryRow,
  ClientRow,
  DataColor,
  ExpenseRow,
  IncomeRow,
  ProjectRow,
  ProjectStatus,
  ScheduleRow,
  TaskRow,
  TaskStateCategory,
  TaskStateRow,
  TransferRow,
  TypeCategoriesClientRow,
} from "../../domain/types";

// ─── TaskStateRow ───────────────────────────────────────────────────────────

export interface TaskStateDbRow {
  tast_id: string;
  tast_user_id: string;
  tast_name: string;
  tast_order: number;
  /** Color de dato (token del design system). `null` = sin color. */
  tast_color: string | null;
  /**
   * What the column MEANS to the product (migration 014). The set is
   * closed by the database (CHECK `tast_category_check`).
   */
  tast_category: TaskStateCategory;
  tast_created_at: Date;
  tast_deleted_at: Date | null;
}

export function mapTaskStateRow(row: TaskStateDbRow): TaskStateRow {
  return {
    id: row.tast_id,
    userId: row.tast_user_id,
    name: row.tast_name,
    order: row.tast_order,
    color: (row.tast_color as DataColor | null) ?? null,
    category: row.tast_category,
    createdAt: row.tast_created_at,
    deletedAt: row.tast_deleted_at,
  };
}

// ─── TaskRow ────────────────────────────────────────────────────────────────

export interface TaskDbRow {
  task_id: string;
  task_user_id: string;
  task_title: string;
  task_description: string | null;
  task_clie_id: string | null;
  /** NULL = the task has no type (PRD-v5 §12.1-3). */
  task_type_id: string | null;
  task_cate_id: string | null;
  task_tast_id: string;
  task_kanban_order: number;
  /** Vencimiento (TIMESTAMPTZ). `null` = la task no vence. */
  task_due_date: Date | null;
  // ─── Campos lineales (migración 014) ──────────────────────────────────
  /** NULL = la task no tiene proyecto. */
  task_proj_id: string | null;
  /** NULL = todavía no tiene número. */
  task_number: number | null;
  /** NULL = todavía no tiene identificador. */
  task_identifier: string | null;
  task_priority: number;
  /** NUMERIC(6,2) llega como string de pg. */
  task_estimate: string | null;
  /** NULL = la task no tiene padre. */
  task_parent_id: string | null;
  /** Fecha de inicio (columna DATE: pg la devuelve como Date). */
  task_start_date: Date | null;
  task_started_at: Date | null;
  task_completed_at: Date | null;
  task_canceled_at: Date | null;
  task_archived_at: Date | null;
  /** NULL = el producto todavía no sabe si la task es facturable. */
  task_billable: boolean | null;
  /** NUMERIC(19,4) llega como string de pg: es dinero. */
  task_hourly_rate: string | null;
  /**
   * El vector de búsqueda. Lo calcula Postgres (columna GENERATED) y
   * rechaza cualquier escritura: por eso NO se lleva a la fila de dominio,
   * donde no hay forma de escribirlo.
   */
  task_search: string;
  task_created_at: Date;
  task_updated_at: Date;
  task_deleted_at: Date | null;
}

export function mapTaskRow(row: TaskDbRow): TaskRow {
  return {
    id: row.task_id,
    userId: row.task_user_id,
    title: row.task_title,
    description: row.task_description,
    clientId: row.task_clie_id,
    typeId: row.task_type_id,
    categoryId: row.task_cate_id,
    stateId: row.task_tast_id,
    kanbanOrder: row.task_kanban_order,
    dueDate: row.task_due_date ?? null,
    createdAt: row.task_created_at,
    updatedAt: row.task_updated_at,
    deletedAt: row.task_deleted_at,
    projectId: row.task_proj_id ?? null,
    number: row.task_number ?? null,
    identifier: row.task_identifier ?? null,
    priority: row.task_priority,
    estimate: row.task_estimate ?? null,
    parentId: row.task_parent_id ?? null,
    // La fecha de inicio es una columna DATE: el cable habla "YYYY-MM-DD".
    startDate: row.task_start_date ? toDateString(row.task_start_date) : null,
    startedAt: row.task_started_at ?? null,
    completedAt: row.task_completed_at ?? null,
    canceledAt: row.task_canceled_at ?? null,
    archivedAt: row.task_archived_at ?? null,
    billable: row.task_billable ?? null,
    hourlyRate: row.task_hourly_rate ?? null,
  };
}

// ─── ClientRow ──────────────────────────────────────────────────────────────

export interface ClientDbRow {
  clie_id: string;
  clie_user_id: string;
  clie_name: string;
  clie_email: string | null;
  clie_areaphone: string | null;
  clie_phone: string | null;
  clie_created_at: Date;
  clie_updated_at: Date;
  clie_deleted_at: Date | null;
}

export function mapClientRow(row: ClientDbRow): ClientRow {
  return {
    id: row.clie_id,
    userId: row.clie_user_id,
    name: row.clie_name,
    email: row.clie_email,
    areaPhone: row.clie_areaphone,
    phone: row.clie_phone,
    createdAt: row.clie_created_at,
    updatedAt: row.clie_updated_at,
    deletedAt: row.clie_deleted_at,
  };
}

// ─── ProjectRow ───────────────────────────────────────────────────────────

export interface ProjectDbRow {
  proj_id: string;
  proj_user_id: string;
  proj_name: string;
  proj_key: string;
  proj_description: string | null;
  proj_clie_id: string | null;
  proj_status: string;
  /** pg devuelve las columnas DATE como Date. */
  proj_start_date: Date | null;
  proj_target_date: Date | null;
  proj_color: string | null;
  proj_icon: string | null;
  /** NUMERIC(19,4) llega como string de pg. */
  proj_hourly_rate: string | null;
  proj_order: number;
  proj_next_number: number;
  proj_created_at: Date;
  proj_updated_at: Date;
  proj_deleted_at: Date | null;
}

export function mapProjectRow(row: ProjectDbRow): ProjectRow {
  return {
    id: row.proj_id,
    userId: row.proj_user_id,
    name: row.proj_name,
    key: row.proj_key,
    description: row.proj_description,
    clientId: row.proj_clie_id,
    status: row.proj_status as ProjectStatus,
    startDate: row.proj_start_date ? toDateString(row.proj_start_date) : null,
    targetDate: row.proj_target_date ? toDateString(row.proj_target_date) : null,
    color: (row.proj_color as DataColor | null) ?? null,
    icon: row.proj_icon,
    hourlyRate: row.proj_hourly_rate,
    order: row.proj_order,
    nextNumber: row.proj_next_number,
    createdAt: row.proj_created_at,
    updatedAt: row.proj_updated_at,
    deletedAt: row.proj_deleted_at,
  };
}

// ─── IncomeRow ──────────────────────────────────────────────────────────────

/**
 * The DATE columns arrive from pg as a `Date` (local midnight) but the wire
 * speaks "YYYY-MM-DD". The date is formatted in LOCAL time: in UTC a user
 * with a negative offset would see the day before.
 */
export function toDateString(value: Date | string): string {
  if (typeof value === "string") return value;
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${value.getFullYear()}-${month}-${day}`;
}

export interface IncomeDbRow {
  inco_id: string;
  inco_user_id: string;
  inco_acco_id: string;
  inco_amount: string; // pg NUMERIC → string
  inco_currency_id: string;
  inco_description: string | null;
  inco_category: string | null;
  /** NULL = sin cliente (migración 015). */
  inco_clie_id: string | null;
  inco_date: Date; // pg devuelve las columnas DATE como Date
  inco_created_at: Date;
  inco_updated_at: Date;
  inco_deleted_at: Date | null;
}

export function mapIncomeRow(row: IncomeDbRow): IncomeRow {
  return {
    id: row.inco_id,
    userId: row.inco_user_id,
    accountId: row.inco_acco_id,
    amount: row.inco_amount,
    currencyId: row.inco_currency_id,
    description: row.inco_description,
    category: row.inco_category,
    clientId: row.inco_clie_id ?? null,
    date: toDateString(row.inco_date),
    createdAt: row.inco_created_at,
    updatedAt: row.inco_updated_at,
    deletedAt: row.inco_deleted_at,
  };
}

// ─── ExpenseRow ────────────────────────────────────────────────────────────

export interface ExpenseDbRow {
  expe_id: string;
  expe_user_id: string;
  expe_acco_id: string;
  expe_amount: string;
  expe_currency_id: string;
  expe_description: string | null;
  expe_category: string | null;
  /** NULL = sin cliente (migración 015). */
  expe_clie_id: string | null;
  expe_date: Date;
  expe_receipt_url: string | null;
  expe_created_at: Date;
  expe_updated_at: Date;
  expe_deleted_at: Date | null;
}

export function mapExpenseRow(row: ExpenseDbRow): ExpenseRow {
  return {
    id: row.expe_id,
    userId: row.expe_user_id,
    accountId: row.expe_acco_id,
    amount: row.expe_amount,
    currencyId: row.expe_currency_id,
    description: row.expe_description,
    category: row.expe_category,
    clientId: row.expe_clie_id ?? null,
    date: toDateString(row.expe_date),
    receiptUrl: row.expe_receipt_url,
    createdAt: row.expe_created_at,
    updatedAt: row.expe_updated_at,
    deletedAt: row.expe_deleted_at,
  };
}

// ─── TransferRow ────────────────────────────────────────────────────────────

export interface TransferDbRow {
  tran_id: string;
  tran_user_id: string;
  tran_from_acco_id: string;
  tran_to_acco_id: string;
  tran_amount: string;
  tran_currency_id: string;
  tran_description: string | null;
  tran_date: Date;
  tran_created_at: Date;
  tran_deleted_at: Date | null;
}

export function mapTransferRow(row: TransferDbRow): TransferRow {
  return {
    id: row.tran_id,
    userId: row.tran_user_id,
    fromAccountId: row.tran_from_acco_id,
    toAccountId: row.tran_to_acco_id,
    amount: row.tran_amount,
    currencyId: row.tran_currency_id,
    description: row.tran_description,
    date: toDateString(row.tran_date),
    createdAt: row.tran_created_at,
    deletedAt: row.tran_deleted_at,
  };
}

// ─── ScheduleRow ────────────────────────────────────────────────────────────

export interface ScheduleDbRow {
  sche_id: string;
  sche_user_id: string;
  sche_name: string;
  sche_acco_id: string;
  sche_amount: string;
  sche_currency_id: string;
  sche_frequency: string;
  sche_next_run_date: string;
  sche_is_active: boolean;
  sche_description: string | null;
  sche_created_at: Date;
  sche_updated_at: Date;
  sche_deleted_at: Date | null;
}

export function mapScheduleRow(row: ScheduleDbRow): ScheduleRow {
  return {
    id: row.sche_id,
    userId: row.sche_user_id,
    name: row.sche_name,
    accountId: row.sche_acco_id,
    amount: row.sche_amount,
    currencyId: row.sche_currency_id,
    frequency: row.sche_frequency as ScheduleRow["frequency"],
    nextRunDate: row.sche_next_run_date,
    isActive: row.sche_is_active,
    description: row.sche_description,
    createdAt: row.sche_created_at,
    updatedAt: row.sche_updated_at,
    deletedAt: row.sche_deleted_at,
  };
}

// ─── CategoryRow ────────────────────────────────────────────────────────────

export interface CategoryDbRow {
  cate_id: string;
  cate_user_id: string;
  cate_name: string;
  cate_type_id: string;
  /** Color de dato (token del design system). `null` = sin color. */
  cate_color: string | null;
  cate_created_at: Date;
  cate_deleted_at: Date | null;
}

export function mapCategoryRow(row: CategoryDbRow): CategoryRow {
  return {
    id: row.cate_id,
    userId: row.cate_user_id,
    name: row.cate_name,
    typeId: row.cate_type_id,
    color: (row.cate_color as DataColor | null) ?? null,
    createdAt: row.cate_created_at,
    deletedAt: row.cate_deleted_at,
  };
}

// ─── AttachmentRow ──────────────────────────────────────────────────────────

export interface AttachmentDbRow {
  atta_id: string;
  atta_user_id: string;
  atta_s3id: string;
  atta_title: string;
  atta_format: string;
  atta_created_at: Date;
  atta_updated_at: Date;
  atta_deleted_at: Date | null;
}

export function mapAttachmentRow(row: AttachmentDbRow): AttachmentRow {
  return {
    id: row.atta_id,
    userId: row.atta_user_id,
    s3Id: row.atta_s3id,
    title: row.atta_title,
    format: row.atta_format,
    createdAt: row.atta_created_at,
    updatedAt: row.atta_updated_at,
    deletedAt: row.atta_deleted_at,
  };
}

// ─── TypeCategoriesClientRow ────────────────────────────────────────────────

export interface TypeCategoriesClientDbRow {
  tccl_id: string;
  tccl_user_id: string;
  tccl_type_id: string;
  tccl_cate_id: string;
  tccl_clie_id: string | null;
  tccl_created_at: Date;
  tccl_updated_at: Date;
  tccl_deleted_at: Date | null;
}

export function mapTypeCategoriesClientRow(
  row: TypeCategoriesClientDbRow,
): TypeCategoriesClientRow {
  return {
    id: row.tccl_id,
    userId: row.tccl_user_id,
    typeId: row.tccl_type_id,
    categoryId: row.tccl_cate_id,
    clientId: row.tccl_clie_id,
    createdAt: row.tccl_created_at,
    updatedAt: row.tccl_updated_at,
    deletedAt: row.tccl_deleted_at,
  };
}
