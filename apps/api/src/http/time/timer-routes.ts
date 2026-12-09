import { z } from "zod";
import {
  startTimerInputSchema,
  stopTimerInputSchema,
  heartbeatTimerInputSchema,
  listTimerRunsInputSchema,
} from "@crm/contract";
import type { StartTimer } from "../../application/timers/start-timer";
import type { StopTimer } from "../../application/timers/stop-timer";
import type { HeartbeatTimer } from "../../application/timers/heartbeat-timer";
import type { GetCurrentTimer } from "../../application/timers/get-current-timer";
import type { ListTimerRuns } from "../../application/timers/list-timer-runs";
import type { TimerRunRow } from "../../domain/ports/timer-run-repository";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * The oRPC procedures of the TIMER of /time (PRD-v4 §8.5).
 *
 * The namespace `time` is the timer (bar, history and chart). The
 * namespace `schedules` is another context (the recurring billing rules)
 * and it lives in `../schedules/schedules-routes.ts` (S4: one word, one
 * meaning).
 */

export interface TimerRouteDependencies {
  startTimer: StartTimer;
  stopTimer: StopTimer;
  heartbeatTimer: HeartbeatTimer;
  getCurrentTimer: GetCurrentTimer;
  listTimerRuns: ListTimerRuns;
}

type StartTimerInput = z.infer<typeof startTimerInputSchema>;
type StopTimerInput = z.infer<typeof stopTimerInputSchema>;
type HeartbeatTimerInput = z.infer<typeof heartbeatTimerInputSchema>;
type ListTimerRunsInput = z.infer<typeof listTimerRunsInputSchema>;

// The input schemas come from the contract (`@crm/contract`): the API does
// not re-declare what the contract already defines.

function mapTimerRunToContract(row: TimerRunRow) {
  return {
    timer_id: row.id,
    timer_title: row.title,
    timer_task_id: row.taskId,
    timer_client_id: row.clientId,
    timer_type_id: row.typeId,
    timer_category_id: row.categoryId,
    timer_start: row.start,
    timer_end: row.end,
    timer_duration_seconds: row.durationSeconds,
    timer_origin: row.origin,
    timer_last_heartbeat: row.lastHeartbeat,
  };
}

export function createTimerProcedures(deps: TimerRouteDependencies) {
  return {
    current: async ({ context }: ProcedureOptions<unknown>) => {
      const userId = await requireUserId(context);
      const current = await deps.getCurrentTimer.execute({ userId });
      return current ? mapTimerRunToContract(current) : null;
    },

    start: async ({ input, context }: ProcedureOptions<StartTimerInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.startTimer.execute({
        userId,
        title: input.timer_title,
        taskId: input.timer_task_id,
        clientId: input.timer_client_id,
        typeId: input.timer_type_id,
        categoryId: input.timer_category_id,
        origin: input.timer_origin,
      });
      return mapTimerRunToContract(row);
    },

    stop: async ({ input, context }: ProcedureOptions<StopTimerInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.stopTimer.execute({
        userId,
        timerId: input.timer_id,
      });
      return mapTimerRunToContract(row);
    },

    heartbeat: async ({
      input,
      context,
    }: ProcedureOptions<HeartbeatTimerInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.heartbeatTimer.execute({
        userId,
        timerId: input.timer_id,
      });
      return mapTimerRunToContract(row);
    },

    history: async ({
      input,
      context,
    }: ProcedureOptions<ListTimerRunsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listTimerRuns.execute({
        userId,
        ...(input.timer_from ? { from: input.timer_from } : {}),
        ...(input.timer_to ? { to: input.timer_to } : {}),
        ...(input.timer_type_id ? { typeId: input.timer_type_id } : {}),
        ...(input.timer_category_id
          ? { categoryId: input.timer_category_id }
          : {}),
        ...(input.timer_task_id ? { taskId: input.timer_task_id } : {}),
        ...(input.timer_search ? { search: input.timer_search } : {}),
        limit: input.timer_limit,
      });
      return rows.map(mapTimerRunToContract);
    },
  };
}
