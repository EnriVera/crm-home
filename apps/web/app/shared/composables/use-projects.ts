import { ref } from "vue";
import {
  statusForFilter,
  type Project,
  type ProjectStatusFilter,
} from "~/domain/project/entities";
import {
  archiveProject,
  createProject,
  getProject,
  listProjects,
  removeProject,
  reorderProjects,
  updateProject,
  type CreateProjectInput,
  type ProjectOrderItem,
  type UpdateProjectInput,
} from "~/infrastructure/project/orpc-project";

/**
 * useProjects: the state of the projects list (PRD-v5 §7, §12.3).
 *
 * The seven procedures of the namespace are the whole surface of this
 * composable: list, get, create, update, archive, remove and reorder.
 *
 * The filter of the list is the decision L23 left to this unit. PRD-v5 §7
 * declares `status=active|paused|completed|all` for the route, and `all`
 * is the absence of a filter (the API answers every project, the `planned`
 * ones and the `canceled` ones included). The filter defaults to `all`, so
 * nothing is hidden by default and a project archived by `archive` — whose
 * status becomes `canceled` (L22) — stays visible.
 *
 * The list is filtered SERVER-side: the contract's `list` takes the status
 * and the search, and the search matches the name and the key, so a
 * project is found by the prefix its identifiers carry.
 */
export function useProjects() {
  const projects = ref<Project[]>([]);
  const search = ref("");
  const status = ref<ProjectStatusFilter>("all");
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  async function load() {
    isLoading.value = true;
    error.value = null;
    try {
      const filter = statusForFilter(status.value);
      projects.value = await listProjects({
        search: search.value,
        ...(filter ? { status: filter } : {}),
      });
    } catch {
      error.value = "projects.loadError";
    } finally {
      isLoading.value = false;
    }
  }

  /** Filters the list by status and loads it again. */
  async function filterBy(filter: ProjectStatusFilter): Promise<void> {
    status.value = filter;
    await load();
  }

  /** One project by id (the detail of `/projects/:id`). */
  async function get(id: string): Promise<Project> {
    return getProject(id);
  }

  async function add(input: CreateProjectInput): Promise<Project> {
    const created = await createProject(input);
    projects.value = [...projects.value, created];
    return created;
  }

  async function edit(input: UpdateProjectInput): Promise<Project> {
    const updated = await updateProject(input);
    projects.value = projects.value.map((project) =>
      project.id === updated.id ? updated : project,
    );
    return updated;
  }

  /**
   * Archives a project: its status becomes `canceled` and it stays in the
   * list (archiving is not deleting).
   */
  async function archive(id: string): Promise<Project> {
    const archived = await archiveProject(id);
    projects.value = projects.value.map((project) =>
      project.id === archived.id ? archived : project,
    );
    return archived;
  }

  async function remove(id: string): Promise<void> {
    await removeProject(id);
    projects.value = projects.value.filter((project) => project.id !== id);
  }

  /**
   * Writes the manual order of the projects that move.
   *
   * The API answers the projects it wrote, so the ones that did not move
   * keep the place they had.
   */
  async function reorder(items: ProjectOrderItem[]): Promise<Project[]> {
    const moved = await reorderProjects(items);
    const byId = new Map(moved.map((project) => [project.id, project]));
    projects.value = projects.value.map(
      (project) => byId.get(project.id) ?? project,
    );
    return moved;
  }

  return {
    projects,
    search,
    status,
    isLoading,
    error,
    load,
    filterBy,
    get,
    add,
    edit,
    archive,
    remove,
    reorder,
  };
}
