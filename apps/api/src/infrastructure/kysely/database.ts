import {
  type Generated,
  type GeneratedAlways,
  Kysely,
  PostgresDialect,
} from "kysely";
import { Pool } from "pg";
import type { TaskStateCategory } from "../../domain/types";

export interface SinoTable {
 sin_id: number;
 sin_value: number;
 sin_name: string;
}

export interface AppsTable {
 apps_id: string;
 apps_name: string;
}

export interface CurrencyTable {
 curr_id: string;
 curr_name: string;
 curr_symbol: string;
 curr_decimals: number;
}

export interface UserTable {
 user_id: string;
 user_email: string;
 user_name: string;
 user_theme: string;
 /** The studio of the user (editable profile). NULL = not defined. */
 user_studio: string | null;
 user_sino_emailverificado: number;
 user_accepted_terms_at: Date | null;
 user_terms_version: string | null;
 user_created_at: Generated<Date>;
 user_updated_at: Generated<Date>;
 user_deleted_at: Date | null;
}

export interface LoginTable {
 logi_id: string;
 logi_email: string;
 logi_code: string;
 logi_expires_at: Date;
 logi_attempts: number;
 logi_created_at: Generated<Date>;
 logi_consumed_at: Date | null;
}

export interface SessionTable {
 sess_id: string;
 sess_user_id: string;
 sess_token_hash: string;
 sess_expires_at: Date;
 sess_created_at: Generated<Date>;
 sess_deleted_at: Date | null;
}

export interface EmailSendingTable {
 emse_id: string;
 emse_login_id: string;
 emse_from: string;
 emse_to: string;
 emse_subject: string;
 emse_body: string;
 /**
  * The state of the row in OUR queue. `processing` is the state of a row
  * that a worker reserved with a lease (migration 012). The vocabulary that
  * existed before (`pending`, `sent`, `failed`) is not renamed nor
  * constrained.
  */
 emse_status: "pending" | "processing" | "sent" | "failed";
 emse_created_at: Generated<Date>;
 emse_sent_at: Date | null;
 /** Which kind of email the row is (`otp`, `tasks`, …). */
 emse_kind: Generated<string>;
 /** The order of the claim: the lower the number, the sooner. */
 emse_priority: Generated<number>;
 /** The plain-text alternative of `emse_body`. */
 emse_text: Generated<string | null>;
 /** The id the provider gave the message (the SES `MessageId`). */
 emse_provider_ref: Generated<string | null>;
 /** How many times the row was claimed. */
 emse_attempts: Generated<number>;
 /** How many attempts the row has before it is declared failed. */
 emse_max_attempts: Generated<number>;
 /** When the row may be claimed again (NULL = whenever). */
 emse_next_attempt_at: Generated<Date | null>;
 /** Until when the row is reserved by the worker that claimed it. */
 emse_lease_until: Generated<Date | null>;
 /** What the PROVIDER reported (delivered, delayed, bounced, complaint). */
 emse_delivery: Generated<string | null>;
}

export interface TaskStateTable {
 tast_id: string;
 tast_user_id: string;
 tast_name: string;
 tast_order: number;
 /** The colour token of the design system (data-blue to data-gray). NULL = not defined. */
 tast_color: string | null;
 /**
  * What the column MEANS to the product (migration 014): the name of the
  * column belongs to the user, the category belongs to the product. The
  * set is closed and the database keeps it closed (CHECK
  * `tast_category_check`); the DEFAULT is `unstarted`.
  */
 tast_category: Generated<TaskStateCategory>;
 tast_created_at: Generated<Date>;
 tast_deleted_at: Date | null;
}

export interface AccountsTable {
 acco_id: string;
 acco_user_id: string;
 acco_name: string;
 acco_icon: string | null;
 acco_color: string | null;
 acco_curr_id: string;
 acco_initial_amount: string; // NUMERIC(19,4) arrives as a string from the pg driver
 acco_created_at: Generated<Date>;
 acco_deleted_at: Date | null;
}

export interface TypesTable {
 type_id: string;
 type_user_id: string;
 type_name: string;
 /**
  * The array of modules the type belongs to. Empty `{}` means "applies to
  * every module" (the all-modules semantics). Every element is in
  * `{tasks, incomes, expenses, time}`, enforced by the CHECK of migration
  * 007 and renamed in the 010b (`schedules` becomes `time`).
  */
 type_modules: string[];
 /** The colour token of the design system (data-blue to data-gray). NULL = not defined. */
 type_color: string | null;
 type_created_at: Generated<Date>;
 type_deleted_at: Date | null;
}

export interface CategoriesTable {
 cate_id: string;
 cate_user_id: string;
 cate_name: string;
 cate_type_id: string;
 /** The colour token of the design system (data-blue to data-gray). NULL = not defined. */
 cate_color: string | null;
 cate_created_at: Generated<Date>;
 cate_deleted_at: Date | null;
}

export interface ClientTable {
 clie_id: string;
 clie_user_id: string;
 clie_name: string;
 clie_email: string | null;
 clie_areaphone: string | null;
 clie_phone: string | null;
 clie_created_at: Generated<Date>;
 clie_updated_at: Generated<Date>;
 clie_deleted_at: Date | null;
}

export interface ProjectTable {
 proj_id: string;
 proj_user_id: string;
 proj_name: string;
 /** 2 to 5 uppercase letters: the prefix of `<KEY>-<n>`. */
 proj_key: string;
 proj_description: string | null;
 proj_clie_id: string | null;
 /** planned | active | paused | completed | canceled. */
 proj_status: string;
 /** pg returns the DATE columns as Date. */
 proj_start_date: Date | null;
 proj_target_date: Date | null;
 proj_color: string | null;
 proj_icon: string | null;
 /** NUMERIC(19,4) arrives as a string from the pg driver. */
 proj_hourly_rate: string | null;
 proj_order: number;
 /** The counter of the task identifiers: DEFAULT 1, the unit of tasks consumes it. */
 proj_next_number: Generated<number>;
 proj_created_at: Generated<Date>;
 proj_updated_at: Generated<Date>;
 proj_deleted_at: Date | null;
}

export interface IncomeTable {
 inco_id: string;
 inco_user_id: string;
 inco_acco_id: string;
 inco_amount: string; // NUMERIC(19,4) arrives as a string from the pg driver
 inco_currency_id: string;
 inco_description: string | null;
 inco_category: string | null;
 /**
  * The client the income belongs to (migration 015). NULL = no client, and
  * no foreign key on purpose: see the header of the migration.
  */
 inco_clie_id: string | null;
 inco_date: Date; // pg returns the DATE columns as Date
 inco_created_at: Generated<Date>;
 inco_updated_at: Generated<Date>;
 inco_deleted_at: Date | null;
}

export interface ExpenseTable {
 expe_id: string;
 expe_user_id: string;
 expe_acco_id: string;
 expe_amount: string;
 expe_currency_id: string;
 expe_description: string | null;
 expe_category: string | null;
 /**
  * The client the expense belongs to (migration 015). NULL = no client (a
  * structural expense has none), and no foreign key on purpose.
  */
 expe_clie_id: string | null;
 expe_date: Date; // pg returns the DATE columns as Date
 expe_receipt_url: string | null;
 expe_created_at: Generated<Date>;
 expe_updated_at: Generated<Date>;
 expe_deleted_at: Date | null;
}

export interface TransferTable {
 tran_id: string;
 tran_user_id: string;
 tran_from_acco_id: string;
 tran_to_acco_id: string;
 tran_amount: string;
 tran_currency_id: string;
 tran_description: string | null;
 tran_date: Date; // pg returns the DATE columns as Date
 tran_created_at: Generated<Date>;
 tran_deleted_at: Date | null;
}

export interface ScheduleTable {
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
 sche_created_at: Generated<Date>;
 sche_updated_at: Generated<Date>;
 sche_deleted_at: Date | null;
}

export interface TypeCategoriesClientTable {
 tccl_id: string;
 tccl_user_id: string;
 tccl_type_id: string;
 tccl_cate_id: string;
 tccl_clie_id: string | null;
 tccl_created_at: Generated<Date>;
 tccl_updated_at: Generated<Date>;
 tccl_deleted_at: Date | null;
}

export interface AttachmentTable {
 atta_id: string;
 atta_user_id: string;
 atta_s3id: string;
 atta_title: string;
 atta_format: string;
 atta_created_at: Generated<Date>;
 atta_updated_at: Generated<Date>;
 atta_deleted_at: Date | null;
}

export interface TaskAttachmentsTable {
 taat_task_id: string;
 taat_atta_id: string;
 taat_created_at: Generated<Date>;
}

export interface TaskTable {
 task_id: string;
 task_user_id: string;
 task_title: string;
 task_description: string | null;
 task_clie_id: string | null;
 /**
  * The type of the task. NULL = the task has no type (PRD-v5 §12.1-3:
  * the type is optional, quick capture must not be blocked by it).
  */
 task_type_id: string | null;
 task_cate_id: string | null;
 task_tast_id: string;
 task_kanban_order: number;
 /** The deadline (TIMESTAMPTZ). NULL = the task has no deadline. */
 task_due_date: Date | null;
 // ─── Campos lineales (migración 014) ──────────────────────────────────
 /** The project the task belongs to. NULL = the task has no project. */
 task_proj_id: string | null;
 /** The number of the task inside its project. NULL = not assigned yet. */
 task_number: number | null;
 /** The identifier of the task, e.g. `ACME-7`. NULL = not assigned yet. */
 task_identifier: string | null;
 /** 0 = no priority. NOT NULL with DEFAULT 0. */
 task_priority: Generated<number>;
 /**
  * The estimate in hours: NUMERIC(6,2), which arrives as a string from
  * the pg driver (like every other NUMERIC of the repository).
  */
 task_estimate: string | null;
 /** The parent task. NULL = the task has no parent. */
 task_parent_id: string | null;
 /** The planned start (a Postgres DATE: pg returns it as a Date). */
 task_start_date: Date | null;
 /** When the work started. NULL = it has not started. */
 task_started_at: Date | null;
 /** When the work finished. NULL = it is not completed. */
 task_completed_at: Date | null;
 /** When the task was canceled. NULL = it was not canceled. */
 task_canceled_at: Date | null;
 /** When the task was archived. NULL = it is not archived. */
 task_archived_at: Date | null;
 /** NULL = the product does not know whether the task is billable. */
 task_billable: boolean | null;
 /** NUMERIC(19,4) arrives as a string from the pg driver: it is money. */
 task_hourly_rate: string | null;
 /**
  * The full-text search vector: Postgres computes it from the title and
  * the description and REJECTS any write to it.
  *
  * `GeneratedAlways` is `ColumnType<string, never, never>`: the column
  * can be READ but never inserted nor updated, so a future caller cannot
  * try to write it (the type is the guarantee, not a comment).
  */
 task_search: GeneratedAlways<string>;
 task_created_at: Generated<Date>;
 task_updated_at: Generated<Date>;
 task_deleted_at: Date | null;
}

export interface TaskSettingsTable {
 /** The user. It is the PRIMARY KEY: one row per user, enforced by the database. */
 tase_user_id: string;
 /** The key of the identifiers of the tasks of no project. DEFAULT 'CRM'. */
 tase_task_key: Generated<string>;
 /** The counter of the identifiers. DEFAULT 1. */
 tase_next_task_number: Generated<number>;
 /** The scale of the estimates (e.g. `hours`). NULL = not defined. */
 tase_estimate_scale: string | null;
 /** How many days a task stays active before it is archived. DEFAULT 30. */
 tase_auto_archive_days: Generated<number>;
}

export interface TimerRunTable {
  timr_id: string;
  timr_user_id: string;
  timr_title: string;
  timr_task_id: string | null;
  timr_clie_id: string | null;
  timr_type_id: string | null;
  timr_cate_id: string | null;
  timr_start: Date;
  timr_end: Date | null;
  timr_duration_seconds: number | null;
  timr_origin: string;
  timr_last_heartbeat: Date | null;
  timr_created_at: Generated<Date>;
  timr_updated_at: Generated<Date>;
  timr_deleted_at: Date | null;
}

export interface DatabaseSchema {
 sino: SinoTable;
 apps: AppsTable;
 currency: CurrencyTable;
 user: UserTable;
 login: LoginTable;
 session: SessionTable;
 email_sending: EmailSendingTable;
 task_state: TaskStateTable;
 accounts: AccountsTable;
 types: TypesTable;
 categories: CategoriesTable;
 client: ClientTable;
 project: ProjectTable;
 income: IncomeTable;
 expense: ExpenseTable;
 transfer: TransferTable;
 schedule: ScheduleTable;
 timer_run: TimerRunTable;
 type_categories_client: TypeCategoriesClientTable;
 attachments: AttachmentTable;
 task_attachments: TaskAttachmentsTable;
 task: TaskTable;
 task_settings: TaskSettingsTable;
}

export type Database = Kysely<DatabaseSchema>;

// The kysely adapter (D4): lazy by construction, it is NOT instantiated at
// startup; the composition root calls it on demand.
export function createDatabase(
 url: string = process.env.DATABASE_URL ?? "",
): Database {
 return new Kysely<DatabaseSchema>({
  dialect: new PostgresDialect({
   pool: new Pool({ connectionString: url }),
  }),
 });
}
