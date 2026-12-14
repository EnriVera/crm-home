import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The project adapter is the only place of the web app that talks to the
 * API about projects (PRD-v5 §12.3). These tests pin the translation:
 *
 *   - the wire is snake_case (`proj_*`) and the domain speaks camelCase,
 *   - the hourly rate is a decimal STRING (NUMERIC(19,4): a float holds
 *     neither 4 decimals nor 15 integer digits exactly),
 *   - the calendar dates are `YYYY-MM-DD` strings, not Date objects
 *     (they are Postgres DATE, not timestamptz),
 *   - the key is IMMUTABLE: an update never sends `proj_key` (the contract
 *     is strict, so it would answer 400) — L22,
 *   - `null` clears a field and an absent field leaves it alone.
 */
const { orpcMock } = await vi.hoisted(async () => {
  return {
    orpcMock: {
      callProjects: vi.fn(),
    },
  };
});

vi.mock("~/shared/vendor/orpc", () => orpcMock);

import {
  archiveProject,
  createProject,
  getProject,
  listProjects,
  removeProject,
  reorderProjects,
  updateProject,
} from "~/infrastructure/project/orpc-project";

const WIRE_PROJECT = {
  proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
  proj_name: "Rediseño de precios",
  proj_key: "WEB",
  proj_description: null,
  proj_clie_id: null,
  proj_status: "active",
  proj_start_date: "2026-06-01",
  proj_target_date: null,
  proj_color: "data-blue",
  proj_icon: null,
  proj_hourly_rate: "1250.5000",
  proj_order: 1024,
  proj_next_number: 7,
  proj_created_at: "2026-01-01T00:00:00.000Z",
  proj_updated_at: "2026-01-02T00:00:00.000Z",
};

describe("project adapter — la traducción del wire", () => {
  beforeEach(() => {
    for (const mock of Object.values(orpcMock)) mock.mockReset();
    orpcMock.callProjects.mockResolvedValue(WIRE_PROJECT);
  });

  it("mapea el wire snake_case a la forma del dominio", async () => {
    orpcMock.callProjects.mockResolvedValue([WIRE_PROJECT]);

    const [project] = await listProjects();

    expect(project).toEqual({
      id: WIRE_PROJECT.proj_id,
      name: WIRE_PROJECT.proj_name,
      key: WIRE_PROJECT.proj_key,
      description: WIRE_PROJECT.proj_description,
      clientId: WIRE_PROJECT.proj_clie_id,
      status: WIRE_PROJECT.proj_status,
      startDate: WIRE_PROJECT.proj_start_date,
      targetDate: WIRE_PROJECT.proj_target_date,
      color: WIRE_PROJECT.proj_color,
      icon: WIRE_PROJECT.proj_icon,
      hourlyRate: WIRE_PROJECT.proj_hourly_rate,
      order: WIRE_PROJECT.proj_order,
      nextNumber: WIRE_PROJECT.proj_next_number,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    });
  });

  it("la tarifa horaria sigue siendo un string decimal", async () => {
    orpcMock.callProjects.mockResolvedValue([WIRE_PROJECT]);

    const [project] = await listProjects();

    expect(typeof project?.hourlyRate).toBe("string");
    expect(project?.hourlyRate).toBe("1250.5000");
  });

  it("las fechas de calendario siguen siendo strings YYYY-MM-DD", async () => {
    orpcMock.callProjects.mockResolvedValue([WIRE_PROJECT]);

    const [project] = await listProjects();

    expect(project?.startDate).toBe("2026-06-01");
    expect(project?.targetDate).toBeNull();
  });
});

describe("project adapter — el wire de cada procedimiento", () => {
  beforeEach(() => {
    for (const mock of Object.values(orpcMock)) mock.mockReset();
    orpcMock.callProjects.mockResolvedValue(WIRE_PROJECT);
  });

  it("lista sin filtro: no manda status", async () => {
    orpcMock.callProjects.mockResolvedValue([]);

    await listProjects();

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("list");
    expect(input).toEqual({ proj_search: "" });
  });

  it("lista con filtro: manda el status", async () => {
    orpcMock.callProjects.mockResolvedValue([]);

    await listProjects({ search: "web", status: "active" });

    const input = orpcMock.callProjects.mock.calls[0]![1] as Record<
      string,
      unknown
    >;
    expect(input).toEqual({ proj_search: "web", proj_status: "active" });
  });

  it("trae uno: el id y nada más", async () => {
    await getProject("01943f20-7c73-7d20-9471-0e4b5f0d3a01");

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("get");
    expect(input).toEqual({ proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01" });
  });

  it("crea: manda la clave (el servidor la normaliza a mayúsculas)", async () => {
    await createProject({ name: "Rediseño", key: "web" });

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("create");
    expect(input).toMatchObject({ proj_name: "Rediseño", proj_key: "web" });
  });

  it("actualiza: NUNCA manda la clave (es inmutable, L22)", async () => {
    await updateProject({
      id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
      name: "Otro nombre",
    });

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("update");
    expect("proj_key" in (input as Record<string, unknown>)).toBe(false);
  });

  it("actualiza: null limpia el campo y ausente lo deja como estaba", async () => {
    await updateProject({
      id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
      hourlyRate: null,
    });

    const input = orpcMock.callProjects.mock.calls[0]![1] as Record<
      string,
      unknown
    >;
    expect(input.proj_hourly_rate).toBeNull();

    await updateProject({
      id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
      name: "Otro nombre",
    });

    const second = orpcMock.callProjects.mock.calls[1]![1] as Record<
      string,
      unknown
    >;
    expect("proj_hourly_rate" in second).toBe(false);
  });

  it("archiva: el id y nada más", async () => {
    await archiveProject("01943f20-7c73-7d20-9471-0e4b5f0d3a01");

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("archive");
    expect(input).toEqual({ proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01" });
  });

  it("borra: el id y nada más", async () => {
    await removeProject("01943f20-7c73-7d20-9471-0e4b5f0d3a01");

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("remove");
    expect(input).toEqual({ proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01" });
  });

  it("reordena: los pares id/orden", async () => {
    orpcMock.callProjects.mockResolvedValue([WIRE_PROJECT]);

    await reorderProjects([
      { id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01", order: 2 },
      { id: "01943f20-7c73-7d20-9471-0e4b5f0d3a02", order: 1 },
    ]);

    const [procedure, input] = orpcMock.callProjects.mock.calls[0]!;
    expect(procedure).toBe("reorder");
    expect(input).toEqual([
      { proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01", proj_order: 2 },
      { proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a02", proj_order: 1 },
    ]);
  });
});
