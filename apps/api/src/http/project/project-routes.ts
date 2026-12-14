import { z } from "zod";
import {
  listProjectsInputSchema,
  getProjectInputSchema,
  createProjectInputSchema,
  updateProjectInputSchema,
  archiveProjectInputSchema,
  removeProjectInputSchema,
  reorderProjectsInputSchema,
} from "@crm/contract/project";
import { ListProjects } from "../../application/projects/list-projects";
import { GetProject } from "../../application/projects/get-project";
import { CreateProject } from "../../application/projects/create-project";
import { UpdateProject } from "../../application/projects/update-project";
import { ArchiveProject } from "../../application/projects/archive-project";
import { RemoveProject } from "../../application/projects/remove-project";
import { ReorderProjects } from "../../application/projects/reorder-projects";
import { ProjectNotFound } from "../../application/projects/errors";
import type { ProjectRow } from "../../domain/types";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * The oRPC procedures of the `projects` context.
 *
 * The input arrives validated by the schemas of the contract
 * (`packages/contract/src/project/contracts.ts`) and the `userId` comes from
 * the session (through the context), never from a header.
 *
 * The path of every procedure is the segment of the namespace: the router
 * serves them at `/rpc/projects/*`, because that is the key this router has
 * inside `rootContract` (L6).
 */

export interface ProjectRouteDependencies {
  listProjects: ListProjects;
  getProject: GetProject;
  createProject: CreateProject;
  updateProject: UpdateProject;
  archiveProject: ArchiveProject;
  removeProject: RemoveProject;
  reorderProjects: ReorderProjects;
}

// The input schemas come from the contract (`@crm/contract/project`): the
// API does not re-declare what the contract already defines.
type ListProjectsInput = z.infer<typeof listProjectsInputSchema>;
type GetProjectInput = z.infer<typeof getProjectInputSchema>;
type CreateProjectInput = z.infer<typeof createProjectInputSchema>;
type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;
type ArchiveProjectInput = z.infer<typeof archiveProjectInputSchema>;
type RemoveProjectInput = z.infer<typeof removeProjectInputSchema>;
type ReorderProjectsInput = z.infer<typeof reorderProjectsInputSchema>;

function mapProjectRowToContract(row: ProjectRow) {
  return {
    proj_id: row.id,
    proj_name: row.name,
    proj_key: row.key,
    proj_description: row.description,
    proj_clie_id: row.clientId,
    proj_status: row.status,
    proj_start_date: row.startDate,
    proj_target_date: row.targetDate,
    proj_color: row.color,
    proj_icon: row.icon,
    proj_hourly_rate: row.hourlyRate,
    proj_order: row.order,
    proj_next_number: row.nextNumber,
    proj_created_at: row.createdAt,
    proj_updated_at: row.updatedAt,
  };
}

export function createProjectProcedures(deps: ProjectRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListProjectsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listProjects.execute({
        userId,
        search: input.proj_search,
        ...(input.proj_status ? { status: input.proj_status } : {}),
      });
      return rows.map(mapProjectRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetProjectInput>) => {
      const userId = await requireUserId(context);
      const found = await deps.getProject.execute({
        userId,
        projectId: input.proj_id,
      });
      if (!found) {
        throw new ProjectNotFound();
      }
      return mapProjectRowToContract(found);
    },

    create: async ({ input, context }: ProcedureOptions<CreateProjectInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createProject.execute({
        userId,
        name: input.proj_name,
        key: input.proj_key,
        description: input.proj_description ?? null,
        clientId: input.proj_clie_id ?? null,
        startDate: input.proj_start_date ?? null,
        targetDate: input.proj_target_date ?? null,
        color: input.proj_color ?? null,
        icon: input.proj_icon ?? null,
        hourlyRate: input.proj_hourly_rate ?? null,
      });
      return mapProjectRowToContract(row);
    },

    update: async ({ input, context }: ProcedureOptions<UpdateProjectInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateProject.execute({
        userId,
        projectId: input.proj_id,
        // `undefined` (the field is absent) means "leave it alone" and
        // `null` means "clear it": the use case tells them apart.
        ...(input.proj_name !== undefined
          ? { name: input.proj_name }
          : {}),
        ...(input.proj_description !== undefined
          ? { description: input.proj_description }
          : {}),
        ...(input.proj_clie_id !== undefined
          ? { clientId: input.proj_clie_id }
          : {}),
        ...(input.proj_status !== undefined ? { status: input.proj_status } : {}),
        ...(input.proj_start_date !== undefined
          ? { startDate: input.proj_start_date }
          : {}),
        ...(input.proj_target_date !== undefined
          ? { targetDate: input.proj_target_date }
          : {}),
        ...(input.proj_color !== undefined ? { color: input.proj_color } : {}),
        ...(input.proj_icon !== undefined ? { icon: input.proj_icon } : {}),
        ...(input.proj_hourly_rate !== undefined
          ? { hourlyRate: input.proj_hourly_rate }
          : {}),
      });
      return mapProjectRowToContract(row);
    },

    /**
     * Archiving takes the project out of the working set without deleting
     * anything: its state becomes `canceled` and its tasks keep their
     * identifiers (D-v5-6).
     */
    archive: async ({
      input,
      context,
    }: ProcedureOptions<ArchiveProjectInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.archiveProject.execute({
        userId,
        projectId: input.proj_id,
      });
      return mapProjectRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveProjectInput>) => {
      const userId = await requireUserId(context);
      await deps.removeProject.execute({
        userId,
        projectId: input.proj_id,
      });
      return { ok: true as const };
    },

    reorder: async ({
      input,
      context,
    }: ProcedureOptions<ReorderProjectsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.reorderProjects.execute({
        userId,
        orders: input.map((item) => ({
          projectId: item.proj_id,
          order: item.proj_order,
        })),
      });
      return rows.map(mapProjectRowToContract);
    },
  };
}
