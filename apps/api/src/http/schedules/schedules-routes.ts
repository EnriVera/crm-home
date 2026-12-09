import { z } from "zod";
import {
  createScheduleInputSchema,
  removeScheduleInputSchema,
  updateScheduleInputSchema,
  listSchedulesInputSchema,
  getScheduleInputSchema,
} from "@crm/contract/schedule";
import { ListSchedules } from "../../application/schedules/list-schedules";
import { CreateSchedule } from "../../application/schedules/create-schedule";
import { UpdateSchedule } from "../../application/schedules/update-schedule";
import { RemoveSchedule } from "../../application/schedules/remove-schedule";
import { ScheduleNotFound } from "../../application/schedules/errors";
import type { ScheduleRow } from "../../domain/types";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * The oRPC procedures of the `schedules` context (the recurring billing
 * rules, NOT the timer, which lives under `timers`).
 */

export interface SchedulesRouteDependencies {
  listSchedules: ListSchedules;
  createSchedule: CreateSchedule;
  updateSchedule: UpdateSchedule;
  removeSchedule: RemoveSchedule;
}

type ListSchedulesInput = z.infer<typeof listSchedulesInputSchema>;
type CreateScheduleInput = z.infer<typeof createScheduleInputSchema>;
type UpdateScheduleInput = z.infer<typeof updateScheduleInputSchema>;
type RemoveScheduleInput = z.infer<typeof removeScheduleInputSchema>;
type GetScheduleInput = z.infer<typeof getScheduleInputSchema>;

/**
 * `sche_next_run_date` is a DATE column: the driver of Postgres returns it
 * as a `Date` (although the type of the domain says `string`). The
 * contract declares it as a string (the wire of before was an ISO
 * string), so it is normalised here for the output to stay the same.
 */
function toWireDate(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapScheduleRowToContract(row: ScheduleRow) {
  return {
    sche_id: row.id,
    sche_name: row.name,
    sche_account_id: row.accountId,
    sche_amount: row.amount,
    sche_currency_id: row.currencyId,
    sche_frequency: row.frequency,
    sche_next_run_date: toWireDate(row.nextRunDate),
    sche_is_active: row.isActive,
    sche_description: row.description,
    sche_created_at: row.createdAt,
    sche_updated_at: row.updatedAt,
  };
}

export function createScheduleProcedures(deps: SchedulesRouteDependencies) {
  return {
    list: async ({
      input,
      context,
    }: ProcedureOptions<ListSchedulesInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listSchedules.execute({
        userId,
        limit: input.limit,
      });
      return rows.map(mapScheduleRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetScheduleInput>) => {
      const userId = await requireUserId(context);
      const result = await deps.listSchedules.execute({
        userId,
        limit: 100,
      });
      const found = result.find((row) => row.id === input.sche_id);
      if (!found) {
        throw new ScheduleNotFound();
      }
      return mapScheduleRowToContract(found);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateScheduleInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createSchedule.execute({
        userId,
        name: input.sche_name,
        accountId: input.sche_account_id,
        amount: input.sche_amount,
        currencyId: input.sche_currency_id,
        frequency: input.sche_frequency,
        nextRunDate: input.sche_next_run_date,
        isActive: input.sche_is_active ?? true,
        description: input.sche_description ?? null,
      });
      return mapScheduleRowToContract(row);
    },

    update: async ({
      input,
      context,
    }: ProcedureOptions<UpdateScheduleInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateSchedule.execute({
        userId,
        scheduleId: input.sche_id,
        name: input.sche_name,
        accountId: input.sche_account_id,
        amount: input.sche_amount,
        currencyId: input.sche_currency_id,
        frequency: input.sche_frequency,
        nextRunDate: input.sche_next_run_date,
        isActive: input.sche_is_active,
        description: input.sche_description,
      });
      return mapScheduleRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveScheduleInput>) => {
      const userId = await requireUserId(context);
      await deps.removeSchedule.execute({
        userId,
        scheduleId: input.sche_id,
      });
      return { ok: true as const };
    },
  };
}
