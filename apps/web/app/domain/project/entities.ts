/**
 * Project read/write model — pure TypeScript (PRD-v4 §11.4).
 *
 * The wire format is snake_case (`proj_*`, the prefix of the table
 * `project`); the domain speaks camelCase. The mapping lives in the
 * infrastructure adapter, so nothing here knows about orpc.
 *
 * What the wire carries and what it does not (verified against
 * `packages/contract/src/project/contracts.ts`):
 * - the key is 2 to 5 uppercase letters and it is IMMUTABLE after the
 *   creation: it is the prefix of the identifier of every task of the
 *   project (`<KEY>-<n>`, D-v5-6), so rewriting it would leave the
 *   existing tasks with an identifier that no longer matches their
 *   project (L22);
 * - the hourly rate is a decimal STRING (NUMERIC(19,4)): a float holds
 *   neither 4 decimals nor 15 integer digits exactly;
 * - the start and target dates are calendar dates (`YYYY-MM-DD`), not
 *   timestamps: they are Postgres DATE columns.
 */

import type { DataColorToken } from "~/domain/config/entities";

/**
 * The lifecycle of a project (PRD-v5 §8.1).
 *
 * `canceled` is what `archive` sets: it is the only value that says "this
 * project is not in play any more" without claiming that the goal was
 * reached. `completed` is for the outcome the user declares through
 * `update` (L22).
 *
 * The set is closed and it is the same one the contract declares
 * (`projectStatusSchema`): the API rejects anything outside it.
 */
export const PROJECT_STATUSES = [
  "planned",
  "active",
  "paused",
  "completed",
  "canceled",
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** A project (PRD-v5 §8.1). */
export interface Project {
  id: string;
  name: string;
  /** 2 to 5 uppercase letters: the prefix of `<KEY>-<n>` (D-v5-6). */
  key: string;
  description: string | null;
  clientId: string | null;
  status: ProjectStatus;
  /** `YYYY-MM-DD`. */
  startDate: string | null;
  /** `YYYY-MM-DD`. */
  targetDate: string | null;
  /** The data color token (PRD-v4 §11.3); null = no color. */
  color: DataColorToken | null;
  /** The name of a vendored Keyline icon; null = no icon. */
  icon: string | null;
  /** NUMERIC(19,4) as a string; null = the project has no rate of its own. */
  hourlyRate: string | null;
  /** Fractional manual order. */
  order: number;
  /** The next number this project hands to a task identifier (D-v5-6). */
  nextNumber: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The values the filter of the list takes (PRD-v5 §7).
 *
 * The route declares `status=active|paused|completed|all`, so those are
 * the four values. `all` is NOT a status of the project: it is the
 * absence of a filter, and the API answers every project — the `planned`
 * and the `canceled` ones included. Those two are reachable under `all`
 * and under nothing else, and `all` is the default, so nothing is hidden
 * by default. Widening the set is a change of PRD-v5 §7, not of this file.
 */
export const PROJECT_STATUS_FILTERS = [
  "all",
  "active",
  "paused",
  "completed",
] as const;

export type ProjectStatusFilter = (typeof PROJECT_STATUS_FILTERS)[number];

/**
 * The status the wire takes for a filter value.
 *
 * `all` maps to `undefined`: the contract's `proj_status` is optional and
 * "absent = every status" (`listProjectsInputSchema`).
 */
export function statusForFilter(
  filter: ProjectStatusFilter,
): ProjectStatus | undefined {
  return filter === "all" ? undefined : filter;
}
