import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * useProjects: the state of the projects list (PRD-v5 §7, §12.3).
 *
 * The composable is the only consumer of the seven procedures of the
 * namespace, so these tests pin what it does with each one: what it asks
 * the adapter for, and what it does with the answer.
 *
 * The filter is the decision L23 left to this unit: the route declares
 * `status=active|paused|completed|all` (PRD-v5 §7), and `all` is not a
 * status of the project but "no filter": the API answers every project,
 * the `planned` ones and the `canceled` ones included.
 */
const { adapterMock } = await vi.hoisted(async () => {
  return {
    adapterMock: {
      listProjects: vi.fn(),
      getProject: vi.fn(),
      createProject: vi.fn(),
      updateProject: vi.fn(),
      archiveProject: vi.fn(),
      removeProject: vi.fn(),
      reorderProjects: vi.fn(),
    },
  };
});

vi.mock("~/infrastructure/project/orpc-project", () => adapterMock);

import { useProjects } from "~/shared/composables/use-projects";
import type { Project } from "~/domain/project/entities";

function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    name: `Proyecto ${id}`,
    key: "WEB",
    description: null,
    clientId: null,
    status: "active",
    startDate: null,
    targetDate: null,
    color: null,
    icon: null,
    hourlyRate: null,
    order: 1,
    nextNumber: 1,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("use-projects", () => {
  beforeEach(() => {
    for (const mock of Object.values(adapterMock)) mock.mockReset();
    adapterMock.listProjects.mockResolvedValue([]);
  });

  it("carga la lista sin filtro de status (el filtro por defecto es 'all')", async () => {
    const { load } = useProjects();

    await load();

    expect(adapterMock.listProjects).toHaveBeenCalledWith({ search: "" });
  });

  it("el filtro 'all' NO manda un status: la API responde todos", async () => {
    // 'all' no es un estado del proyecto: es la ausencia de filtro, así
    // que los proyectos 'planned' y 'canceled' llegan bajo 'all'.
    const { load, filterBy } = useProjects();

    await filterBy("all");

    expect(adapterMock.listProjects).toHaveBeenCalledWith({ search: "" });
  });

  it("filtra por status y recarga", async () => {
    const { filterBy } = useProjects();

    await filterBy("active");

    expect(adapterMock.listProjects).toHaveBeenCalledWith({
      search: "",
      status: "active",
    });
  });

  it("crea un proyecto y lo deja en la lista", async () => {
    adapterMock.createProject.mockResolvedValue(project("nuevo"));

    const { add, projects } = useProjects();

    const created = await add({ name: "Nuevo", key: "web" });

    expect(adapterMock.createProject).toHaveBeenCalledWith({
      name: "Nuevo",
      key: "web",
    });
    expect(created.id).toBe("nuevo");
    expect(projects.value.map((p) => p.id)).toEqual(["nuevo"]);
  });

  it("edita un proyecto y reemplaza el de la lista", async () => {
    adapterMock.listProjects.mockResolvedValue([project("a")]);
    adapterMock.updateProject.mockResolvedValue(project("a", { name: "Editado" }));

    const { load, edit, projects } = useProjects();
    await load();

    await edit({ id: "a", name: "Editado" });

    expect(adapterMock.updateProject).toHaveBeenCalledWith({
      id: "a",
      name: "Editado",
    });
    expect(projects.value[0]?.name).toBe("Editado");
  });

  it("archiva un proyecto: el estado pasa a 'canceled'", async () => {
    adapterMock.listProjects.mockResolvedValue([project("a")]);
    adapterMock.archiveProject.mockResolvedValue(
      project("a", { status: "canceled" }),
    );

    const { load, archive, projects } = useProjects();
    await load();

    await archive("a");

    expect(adapterMock.archiveProject).toHaveBeenCalledWith("a");
    expect(projects.value[0]?.status).toBe("canceled");
  });

  it("borra un proyecto y lo saca de la lista", async () => {
    adapterMock.listProjects.mockResolvedValue([project("a"), project("b")]);

    const { load, remove, projects } = useProjects();
    await load();

    await remove("a");

    expect(adapterMock.removeProject).toHaveBeenCalledWith("a");
    expect(projects.value.map((p) => p.id)).toEqual(["b"]);
  });

  it("reordena y mezcla los proyectos devueltos en la lista", async () => {
    adapterMock.listProjects.mockResolvedValue([
      project("a", { order: 1 }),
      project("b", { order: 2 }),
    ]);
    adapterMock.reorderProjects.mockResolvedValue([
      project("b", { order: 1 }),
    ]);

    const { load, reorder, projects } = useProjects();
    await load();

    await reorder([{ id: "b", order: 1 }]);

    expect(adapterMock.reorderProjects).toHaveBeenCalledWith([
      { id: "b", order: 1 },
    ]);
    const moved = projects.value.find((p) => p.id === "b");
    expect(moved?.order).toBe(1);
    // El que no se movió sigue en la lista.
    expect(projects.value.map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("trae un proyecto por id", async () => {
    adapterMock.getProject.mockResolvedValue(project("a"));

    const { get } = useProjects();

    const found = await get("a");

    expect(adapterMock.getProject).toHaveBeenCalledWith("a");
    expect(found.id).toBe("a");
  });

  it("una carga que falla deja el error y no rompe la lista", async () => {
    adapterMock.listProjects.mockRejectedValue(new Error("boom"));

    const { load, error, projects } = useProjects();

    await load();

    expect(error.value).toBe("projects.loadError");
    expect(projects.value).toEqual([]);
  });
});
