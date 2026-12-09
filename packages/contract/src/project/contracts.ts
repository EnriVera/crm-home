/**
 * Project bounded context — request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas: the API
 * and the frontend import them from here. The wire format uses the `proj_*`
 * prefix of the table `project` (PRD-v5 §12.2), the same way `client_*` and
 * `task_*` carry theirs.
 *
 * The entity fields come from PRD-v5 §8.1: name, key, description,
 * optional client, status, start date, target date, colour (data token),
 * icon (Keyline set name), optional hourly rate and manual order.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";
import {
  calendarDateSchema,
  decimalAmountSchema,
} from "../shared/money/index.js";
// The data colours are the design system's tokens (PRD-v4 §11.3) and the
// task namespace already owns that closed list, so the project namespace
// reuses it instead of declaring a second one.
import { dataColorSchema } from "../task/contracts.js";

/* ============================================================== */
/*  Atomic schemas                                                  */
/* ============================================================== */

/**
 * The lifecycle of a project (PRD-v5 §8.1): `planned`, `active`, `paused`,
 * `completed`, `canceled`.
 *
 * `canceled` is what `archive` sets: it is the only value that means "this
 * project is not in play any more" without claiming the goal was reached.
 * `completed` stays reserved for the outcome the user declares through
 * `update` when the project's goal was actually met.
 */
export const projectStatusSchema = z.enum([
  "planned",
  "active",
  "paused",
  "completed",
  "canceled",
]);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/**
 * The key of a project: 2 to 5 uppercase letters, unique per user
 * (PRD-v5 §8.1). It is the prefix of the task identifier `<KEY>-<n>`
 * (D-v5-6), so the format is strict: no digits, no dashes, and it starts
 * with a letter.
 *
 * The schema normalises before validating (trim + uppercase), so the client
 * may send "web" and the API stores "WEB". Uniqueness is therefore
 * case-insensitive: "web" and "WEB" are the same key.
 */
export const projectKeySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,5}$/, {
    message: "project key must be 2-5 uppercase letters",
  });

export const projectNameSchema = z
  .string()
  .min(1, { message: "project name is required" })
  .max(100, { message: "project name exceeds 100 chars" });

export const projectDescriptionSchema = z.string().max(500).nullable();

export const projectDateSchema = calendarDateSchema("project date");

/**
 * The hourly rate of a project: a decimal string, `null` when the project
 * has no rate of its own (PRD-v5 §8.1, "tarifa por hora opcional").
 *
 * The rate is a NUMERIC(19,4) read as a string, never a number: a float
 * cannot hold 4 decimals and 15 integer digits exactly
 * (`packages/contract/src/shared/money/index.ts`).
 */
export const projectHourlyRateSchema = decimalAmountSchema("hourly rate", true);

/** The icon is the name of a vendored Keyline icon (PRD-v5 §8.1). */
export const projectIconSchema = z.string().max(50).nullable();

/** Manual order. It is fractional, so a move between two rows is one write. */
export const projectOrderSchema = z.number();

/* ============================================================== */
/*  Entity (read-side)                                              */
/* ============================================================== */

export const projectSchema = z.object({
  proj_id: uuidSchema,
  proj_name: z.string(),
  proj_key: z.string(),
  proj_description: z.union([z.string(), z.null()]),
  proj_clie_id: uuidSchema.nullable(),
  proj_status: projectStatusSchema,
  /** `YYYY-MM-DD`. */
  proj_start_date: z.union([z.string(), z.null()]),
  /** `YYYY-MM-DD`. */
  proj_target_date: z.union([z.string(), z.null()]),
  proj_color: dataColorSchema.nullable(),
  proj_icon: z.union([z.string(), z.null()]),
  /** NUMERIC(19,4) as a string. `null` = the project has no rate of its own. */
  proj_hourly_rate: z.union([z.string(), z.null()]),
  proj_order: z.number(),
  /**
   * The next number this project will hand to a task identifier
   * (`<KEY>-<n>`, D-v5-6). It starts at 1 and is consumed by the task
   * creation unit (012), not here.
   */
  proj_next_number: z.number().int(),
  proj_created_at: z.coerce.date(),
  proj_updated_at: z.coerce.date(),
});
/** Wire shape (snake_case). */
export type ProjectWire = z.infer<typeof projectSchema>;

/* ============================================================== */
/*  Inputs (write-side)                                             */
/* ============================================================== */

export const listProjectsInputSchema = z.object({
  proj_search: z.string().max(100).default(""),
  /** Absent = every status. */
  proj_status: projectStatusSchema.optional(),
});

export const getProjectInputSchema = z.object({ proj_id: uuidSchema });

export const createProjectInputSchema = z.object({
  proj_name: projectNameSchema,
  proj_key: projectKeySchema,
  proj_description: projectDescriptionSchema.optional(),
  proj_clie_id: uuidSchema.nullable().optional(),
  proj_start_date: projectDateSchema.nullable().optional(),
  proj_target_date: projectDateSchema.nullable().optional(),
  proj_color: dataColorSchema.nullable().optional(),
  proj_icon: projectIconSchema.optional(),
  proj_hourly_rate: projectHourlyRateSchema.nullable().optional(),
});

/**
 * The key is NOT part of the update: it is the prefix of the identifier of
 * every task of the project (D-v5-6), and rewriting it would leave the
 * existing tasks with an identifier that no longer matches their project.
 * The alias table that keeps old identifiers resolving (PRD-v5 §12.2,
 * `task_key_alias`) belongs to the task unit, not to this one.
 *
 * `undefined` = leave the field alone, `null` = clear it. The two are
 * different and the repository tells them apart with `!== undefined`.
 */
export const updateProjectInputSchema = z
  .object({
    proj_id: uuidSchema,
    proj_name: projectNameSchema.optional(),
    proj_description: projectDescriptionSchema.optional(),
    proj_clie_id: uuidSchema.nullable().optional(),
    proj_status: projectStatusSchema.optional(),
    proj_start_date: projectDateSchema.nullable().optional(),
    proj_target_date: projectDateSchema.nullable().optional(),
    proj_color: dataColorSchema.nullable().optional(),
    proj_icon: projectIconSchema.optional(),
    proj_hourly_rate: projectHourlyRateSchema.nullable().optional(),
  })
  .strict();

export const archiveProjectInputSchema = z.object({ proj_id: uuidSchema });

export const removeProjectInputSchema = z.object({ proj_id: uuidSchema });

export const reorderProjectItemSchema = z.object({
  proj_id: uuidSchema,
  proj_order: projectOrderSchema,
});

export const reorderProjectsInputSchema = z.array(reorderProjectItemSchema).min(1);

const okOutputSchema = z.object({ ok: z.literal(true) });

/* ============================================================== */
/*  Contract router                                                 */
/* ============================================================== */

/**
 * Errors of the projects context.
 *
 * The map lives in the contract because oRPC validates against it the
 * errors the procedure throws: a `code` that is not declared here (or a
 * status that does not match) comes back to the client as `defined: false`
 * (L9). The statuses are the ones of `mapDomainErrorToStatus`
 * (`apps/api/src/http/error-mapping.ts`).
 */
export const projectsErrors = {
  UNAUTHORIZED: { status: 401 },
  PROJECT_NOT_FOUND: { status: 404 },
  INVALID_PROJECT_INPUT: { status: 400 },
  /** The key is already taken by another project of the same user. */
  PROJECT_KEY_TAKEN: { status: 409 },
};

/**
 * The path of every procedure is the structure of the router: the segment
 * is the key of this router inside `rootContract` (`projects`), not a
 * prefix declared here (L6: `oc.prefix` is OpenAPI-only and inert for
 * matching).
 */
export const projectsContract = oc.errors(projectsErrors).router({
  list: oc.input(listProjectsInputSchema).output(z.array(projectSchema)),
  get: oc.input(getProjectInputSchema).output(projectSchema),
  create: oc.input(createProjectInputSchema).output(projectSchema),
  update: oc.input(updateProjectInputSchema).output(projectSchema),
  archive: oc.input(archiveProjectInputSchema).output(projectSchema),
  remove: oc.input(removeProjectInputSchema).output(okOutputSchema),
  /** Every mutation answers the whole updated entity (PRD-v5 §12.3). */
  reorder: oc.input(reorderProjectsInputSchema).output(z.array(projectSchema)),
});

export type ProjectsContract = typeof projectsContract;
