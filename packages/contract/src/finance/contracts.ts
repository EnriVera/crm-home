/**
 * Finance bounded context — request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas. This
 * file uses the wire-format `inco_*` / `expe_*` / `tran_*` prefix; the
 * camelCase income / expense / transfer entities live in the domain
 * layers of apps/api and apps/web.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";
import {
  calendarDateSchema,
  decimalAmountSchema,
} from "../shared/money/index.js";

/* ============================================================== */
/*  Common                                                          */
/* ============================================================== */

const amountSchema = decimalAmountSchema("amount", false);

const dateSchema = calendarDateSchema();

const descriptionSchema = z
  .string()
  .max(500, { message: "description exceeds 500 chars" })
  .nullable()
  .default(null);

const categorySchema = z
  .string()
  .max(100, { message: "category exceeds 100 chars" })
  .nullable()
  .default(null);

/**
 * El cliente del movimiento (S9, D10). Es opcional a propósito: un gasto de
 * estructura no tiene cliente, así que mandarlo omitido significa "sin
 * cliente" y nunca es un error.
 */
const movementClientSchema = uuidSchema.nullable().default(null);

const searchSchema = z.string().max(100).default("");
const limitSchema = z.number().int().min(1).max(100).default(50);

/**
 * Filtro de listado de movimientos (ingresos, gastos y transferencias).
 *
 * El rango de fechas usa la MISMA validación de fecha que la alta: una
 * ventana inválida se rechaza en el contrato, no en la base.
 */
export const listMovementsInputSchema = z.object({
  search: searchSchema,
  date_from: dateSchema.nullable().default(null),
  date_to: dateSchema.nullable().default(null),
  limit: limitSchema,
});

const okOutputSchema = z.object({ ok: z.literal(true) });

/* ============================================================== */
/*  Incomes                                                         */
/* ============================================================== */

export const incomeSchema = z.object({
  inco_id: uuidSchema,
  inco_account_id: uuidSchema,
  inco_amount: z.string(),
  inco_currency_id: uuidSchema,
  inco_description: z.union([z.string(), z.null()]),
  inco_category: z.union([z.string(), z.null()]),
  inco_clie_id: uuidSchema.nullable(),
  inco_date: z.string(),
  inco_created_at: z.coerce.date(),
  inco_updated_at: z.coerce.date(),
});

export const createIncomeInputSchema = z.object({
  inco_account_id: uuidSchema,
  inco_amount: amountSchema,
  inco_currency_id: uuidSchema,
  inco_description: descriptionSchema,
  inco_category: categorySchema,
  inco_clie_id: movementClientSchema,
  inco_date: dateSchema,
});

export const updateIncomeInputSchema = z.object({
  inco_id: uuidSchema,
  inco_account_id: uuidSchema.optional(),
  inco_amount: amountSchema.optional(),
  inco_currency_id: uuidSchema.optional(),
  inco_description: descriptionSchema.optional(),
  inco_category: categorySchema.optional(),
  // Omitido = no se toca; null = se le saca el cliente.
  inco_clie_id: uuidSchema.nullable().optional(),
  inco_date: dateSchema.optional(),
});

export const removeIncomeInputSchema = z.object({ inco_id: uuidSchema });

export const getIncomeInputSchema = z.object({ inco_id: uuidSchema });

/**
 * Errores del contexto incomes.
 *
 * El mapa vive en el contract porque oRPC valida contra él los errores que
 * la procedure lanza: un `code` no declarado (o un status que no coincide)
 * degrada el error a `defined: false` (L9). Los status son los de
 * `mapDomainErrorToStatus` (`apps/api/src/http/error-mapping.ts`).
 */
export const incomesErrors = {
  UNAUTHORIZED: { status: 401 },
  INCOME_NOT_FOUND: { status: 404 },
  INVALID_INCOME_INPUT: { status: 400 },
};

export const incomesContract = oc
  .errors(incomesErrors)
  .router({
    list: oc.input(listMovementsInputSchema).output(z.array(incomeSchema)),
    get: oc.input(getIncomeInputSchema).output(incomeSchema),
    create: oc.input(createIncomeInputSchema).output(incomeSchema),
    update: oc.input(updateIncomeInputSchema).output(incomeSchema),
    remove: oc.input(removeIncomeInputSchema).output(okOutputSchema),
  });

export type IncomesContract = typeof incomesContract;

/* ============================================================== */
/*  Expenses                                                        */
/* ============================================================== */

export const expenseSchema = z.object({
  expe_id: uuidSchema,
  expe_account_id: uuidSchema,
  expe_amount: z.string(),
  expe_currency_id: uuidSchema,
  expe_description: z.union([z.string(), z.null()]),
  expe_category: z.union([z.string(), z.null()]),
  expe_clie_id: uuidSchema.nullable(),
  expe_date: z.string(),
  expe_receipt_url: z.union([z.string(), z.null()]),
  expe_created_at: z.coerce.date(),
  expe_updated_at: z.coerce.date(),
});

export const expenseReceiptUrlSchema = z
  .string()
  .url({ message: "receipt_url must be a valid URL" })
  .max(2000, { message: "receipt_url exceeds 2000 chars" })
  .nullable()
  .default(null);

export const createExpenseInputSchema = z.object({
  expe_account_id: uuidSchema,
  expe_amount: amountSchema,
  expe_currency_id: uuidSchema,
  expe_description: descriptionSchema,
  expe_category: categorySchema,
  expe_clie_id: movementClientSchema,
  expe_date: dateSchema,
  expe_receipt_url: expenseReceiptUrlSchema,
});

export const updateExpenseInputSchema = z.object({
  expe_id: uuidSchema,
  expe_account_id: uuidSchema.optional(),
  expe_amount: amountSchema.optional(),
  expe_currency_id: uuidSchema.optional(),
  expe_description: descriptionSchema.optional(),
  expe_category: categorySchema.optional(),
  // Omitido = no se toca; null = se le saca el cliente.
  expe_clie_id: uuidSchema.nullable().optional(),
  expe_date: dateSchema.optional(),
  expe_receipt_url: expenseReceiptUrlSchema.optional(),
});

export const removeExpenseInputSchema = z.object({ expe_id: uuidSchema });

export const getExpenseInputSchema = z.object({ expe_id: uuidSchema });

export const expensesErrors = {
  UNAUTHORIZED: { status: 401 },
  EXPENSE_NOT_FOUND: { status: 404 },
  INVALID_EXPENSE_INPUT: { status: 400 },
};

export const expensesContract = oc
  .errors(expensesErrors)
  .router({
    list: oc.input(listMovementsInputSchema).output(z.array(expenseSchema)),
    get: oc.input(getExpenseInputSchema).output(expenseSchema),
    create: oc.input(createExpenseInputSchema).output(expenseSchema),
    update: oc.input(updateExpenseInputSchema).output(expenseSchema),
    remove: oc.input(removeExpenseInputSchema).output(okOutputSchema),
  });

export type ExpensesContract = typeof expensesContract;

/* ============================================================== */
/*  Transfers                                                       */
/* ============================================================== */

export const transferSchema = z.object({
  tran_id: uuidSchema,
  tran_from_account_id: uuidSchema,
  tran_to_account_id: uuidSchema,
  tran_amount: z.string(),
  tran_currency_id: uuidSchema,
  tran_description: z.union([z.string(), z.null()]),
  tran_date: z.string(),
  tran_created_at: z.coerce.date(),
});

export const createTransferInputSchema = z.object({
  tran_from_account_id: uuidSchema,
  tran_to_account_id: uuidSchema,
  tran_amount: amountSchema,
  tran_currency_id: uuidSchema,
  tran_description: descriptionSchema,
  tran_date: dateSchema,
});

export const updateTransferInputSchema = z.object({
  tran_id: uuidSchema,
  tran_from_account_id: uuidSchema.optional(),
  tran_to_account_id: uuidSchema.optional(),
  tran_amount: amountSchema.optional(),
  tran_currency_id: uuidSchema.optional(),
  tran_description: descriptionSchema.optional(),
  tran_date: dateSchema.optional(),
});

export const removeTransferInputSchema = z.object({ tran_id: uuidSchema });

export const getTransferInputSchema = z.object({ tran_id: uuidSchema });

export const transfersErrors = {
  UNAUTHORIZED: { status: 401 },
  TRANSFER_NOT_FOUND: { status: 404 },
  INVALID_TRANSFER_INPUT: { status: 400 },
};

export const transfersContract = oc
  .errors(transfersErrors)
  .router({
    list: oc.input(listMovementsInputSchema).output(z.array(transferSchema)),
    get: oc.input(getTransferInputSchema).output(transferSchema),
    create: oc.input(createTransferInputSchema).output(transferSchema),
    update: oc.input(updateTransferInputSchema).output(transferSchema),
    remove: oc.input(removeTransferInputSchema).output(okOutputSchema),
  });

export type TransfersContract = typeof transfersContract;

/* ============================================================== */
/*  Accounts                                                        */
/* ============================================================== */

/**
 * Wire de una cuenta. El `acco_balance` NUNCA se guarda: lo calcula la
 * API en el list (PRD-v2 §8.6 "Saldos calculados, no mutados"):
 * initial + ingresos − gastos + transferencias entrantes − salientes.
 */
export const accountSchema = z.object({
  acco_id: uuidSchema,
  acco_name: z.string(),
  acco_icon: z.union([z.string(), z.null()]),
  acco_color: z.union([z.string(), z.null()]),
  acco_currency_id: uuidSchema,
  /** NUMERIC(19,4) como string (decimal-safe). */
  acco_initial_amount: z.string(),
  acco_balance: z.string(),
  acco_created_at: z.coerce.date(),
});

export const createAccountInputSchema = z.object({
  acco_name: z.string().min(1).max(100),
  acco_icon: z.union([z.string(), z.null()]).default(null),
  acco_color: z.union([z.string(), z.null()]).default(null),
  acco_currency_id: uuidSchema,
  /** Decimal ≥ 0 con hasta 4 decimales (mismo formato y rango que los montos). */
  acco_initial_amount: decimalAmountSchema("initial amount", true),
});

export const accountsErrors = {
  UNAUTHORIZED: { status: 401 },
  ACCOUNT_NOT_FOUND: { status: 404 },
  INVALID_ACCOUNT_INPUT: { status: 400 },
};

export const accountsContract = oc
  .errors(accountsErrors)
  .router({
    list: oc.output(z.array(accountSchema)),
    create: oc.input(createAccountInputSchema).output(accountSchema),
  });

export type AccountsContract = typeof accountsContract;
