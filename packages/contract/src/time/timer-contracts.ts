/**
 * Timer bounded context (the /time of PRD-v4 §8.5): request/response
 * schemas.
 *
 * The namespace `time` is the TIMER: the timer bar, the history and the
 * chart. The namespace `schedules` is ANOTHER context (the recurring
 * billing rules, `../schedule/contracts.ts`) and it is not mixed with this
 * one (S4: one word, one meaning).
 *
 * The wire is snake_case (`timer_*`), the domain is camelCase.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";

export const timerTitleSchema = z
   .string()
   .min(1, { message: "timerTitle is required" })
   .max(255, { message: "timerTitle exceeds 255 chars" });

export const timerRunSchema = z.object({
   timer_id: uuidSchema,
   timer_title: z.string(),
   timer_task_id: uuidSchema.nullable(),
   timer_client_id: uuidSchema.nullable(),
   timer_type_id: uuidSchema.nullable(),
   timer_category_id: uuidSchema.nullable(),
   timer_start: z.coerce.date(),
   timer_end: z.coerce.date().nullable(),
   timer_duration_seconds: z.number().int().nullable(),
   timer_origin: z.enum(["manual", "resumed"]),
   timer_last_heartbeat: z.coerce.date().nullable(),
});

export const startTimerInputSchema = z.object({
   timer_title: timerTitleSchema,
   timer_task_id: uuidSchema.nullable().default(null),
   timer_client_id: uuidSchema.nullable().default(null),
   timer_type_id: uuidSchema.nullable().default(null),
   timer_category_id: uuidSchema.nullable().default(null),
   /** 'resumed' when a run of the history is started again. */
   timer_origin: z.enum(["manual", "resumed"]).default("manual"),
});

export const stopTimerInputSchema = z.object({ timer_id: uuidSchema });

/**
 * The heartbeat carries only the id of the run: the server decides the
 * instant. If the client declared the clock, it could alter its own
 * abandonment by 12 hours and the moment its run closes.
 */
export const heartbeatTimerInputSchema = z.object({
   timer_id: uuidSchema,
});

export const listTimerRunsInputSchema = z.object({
   timer_from: z.coerce.date().optional(),
   timer_to: z.coerce.date().optional(),
   timer_type_id: uuidSchema.optional(),
   timer_category_id: uuidSchema.optional(),
   timer_task_id: uuidSchema.optional(),
   timer_search: z.string().max(100).optional(),
   timer_limit: z.number().int().min(1).max(500).default(100),
});

export const timerErrors = {
   UNAUTHORIZED: { status: 401 },
   TIMER_NOT_FOUND: { status: 404 },
   INVALID_TIMER_INPUT: { status: 400 },
   TIMER_ALREADY_RUNNING: { status: 409 },
};

export const timeContract = oc
   .errors(timerErrors)
   .router({
     /** The run that is running right now (null when there is none). */
     current: oc.output(timerRunSchema.nullable()),
     start: oc.input(startTimerInputSchema).output(timerRunSchema),
     stop: oc.input(stopTimerInputSchema).output(timerRunSchema),
     heartbeat: oc.input(heartbeatTimerInputSchema).output(timerRunSchema),
     history: oc.input(listTimerRunsInputSchema).output(z.array(timerRunSchema)),
   });

export type TimerRunWire = z.infer<typeof timerRunSchema>;
export type TimeContract = typeof timeContract;
