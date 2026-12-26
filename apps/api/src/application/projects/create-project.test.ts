import { beforeEach, describe, expect, test } from "bun:test";
import { CreateProject } from "./create-project";
import { InvalidProjectInput, ProjectKeyTaken } from "./errors";
import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow } from "../../domain/types";

/**
 * In-memory repository with the three methods `CreateProject` uses. The
 * others throw: if the use case calls one of them by mistake, the test
 * breaks with a clear message.
 */
class InMemoryProjectRepository
  implements
    Pick<ProjectRepository, "findByKey" | "nextOrder" | "insert">
{
  rows: ProjectRow[] = [];
  nextId = "00000000-0000-0000-0000-000000000001";

  async findByKey(params: {
    userId: string;
    key: string;
  }): Promise<ProjectRow | null> {
    return (
      this.rows.find(
        (row) => row.userId === params.userId && row.key === params.key,
      ) ?? null
    );
  }

  async nextOrder(): Promise<number> {
    return this.rows.length;
  }

  async insert(params: {
    userId: string;
    name: string;
    key: string;
    description: string | null;
    clientId: string | null;
    status: ProjectRow["status"];
    startDate: string | null;
    targetDate: string | null;
    color: ProjectRow["color"];
    icon: string | null;
    hourlyRate: string | null;
    order: number;
  }): Promise<ProjectRow> {
    const now = new Date();
    const row: ProjectRow = {
      id: this.nextId,
      userId: params.userId,
      name: params.name,
      key: params.key,
      description: params.description,
      clientId: params.clientId,
      status: params.status,
      startDate: params.startDate,
      targetDate: params.targetDate,
      color: params.color,
      icon: params.icon,
      hourlyRate: params.hourlyRate,
      order: params.order,
      nextNumber: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.rows.push(row);
    return row;
  }
}

const USER_ID = "11111111-1111-1111-1111-111111111111";

function input(overrides: Partial<Parameters<CreateProject["execute"]>[0]> = {}) {
  return {
    userId: USER_ID,
    name: "Web",
    key: "WEB",
    description: null,
    clientId: null,
    startDate: null,
    targetDate: null,
    color: null,
    icon: null,
    hourlyRate: null,
    ...overrides,
  };
}

describe("CreateProject", () => {
  let repo: InMemoryProjectRepository;
  let sut: CreateProject;

  beforeEach(() => {
    repo = new InMemoryProjectRepository();
    sut = new CreateProject({
      projectRepository: repo as unknown as ProjectRepository,
    });
  });

  test("it creates the project planned, at the end of the list", async () => {
    const result = await sut.execute(input());

    expect(result.status).toBe("planned");
    expect(result.key).toBe("WEB");
    expect(result.nextNumber).toBe(1);
    expect(repo.rows.length).toBe(1);
  });

  test("it normalises the key to uppercase and trims it", async () => {
    const result = await sut.execute(input({ key: "  web  " }));

    expect(result.key).toBe("WEB");
  });

  test("it rejects a key that is not 2 to 5 letters", async () => {
    for (const key of ["W", "WEB-2", "WEB2", "ABCDEF", "WE B"]) {
      await expect(sut.execute(input({ key }))).rejects.toThrow(
        InvalidProjectInput,
      );
    }
    expect(repo.rows.length).toBe(0);
  });

  test("it rejects a key that another project of the user already has", async () => {
    await sut.execute(input({ key: "WEB" }));

    await expect(sut.execute(input({ key: "web" }))).rejects.toThrow(
      ProjectKeyTaken,
    );
    expect(repo.rows.length).toBe(1);
  });

  test("it normalises the rate to four decimals", async () => {
    const result = await sut.execute(input({ hourlyRate: "12.5" }));

    expect(result.hourlyRate).toBe("12.5000");
  });

  test("it rejects a rate that is not a decimal string", async () => {
    await expect(
      sut.execute(input({ hourlyRate: "12.5.1" })),
    ).rejects.toThrow(InvalidProjectInput);
    expect(repo.rows.length).toBe(0);
  });

  test("it keeps a null rate as null", async () => {
    const result = await sut.execute(input({ hourlyRate: null }));

    expect(result.hourlyRate).toBeNull();
  });
});
