import { beforeEach, describe, expect, test } from "bun:test";
import { ArchiveProject } from "./archive-project";
import { ProjectNotFound } from "./errors";
import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow } from "../../domain/types";

/**
 * In-memory repository with the one method `ArchiveProject` uses: the update
 * of the status.
 */
class InMemoryProjectRepository
  implements Pick<ProjectRepository, "update">
{
  rows: ProjectRow[] = [];

  async update(params: {
    userId: string;
    projectId: string;
    status?: ProjectRow["status"];
  }): Promise<ProjectRow> {
    const row = this.rows.find(
      (candidate) =>
        candidate.id === params.projectId &&
        candidate.userId === params.userId,
    );
    if (!row) {
      // The same message that kysely's `executeTakeFirstOrThrow` raises.
      throw new Error("no result");
    }
    if (params.status) {
      row.status = params.status;
    }
    return row;
  }
}

const USER_ID = "11111111-1111-1111-1111-111111111111";

function project(overrides: Partial<ProjectRow> = {}): ProjectRow {
  const now = new Date();
  return {
    id: "00000000-0000-0000-0000-000000000001",
    userId: USER_ID,
    name: "Web",
    key: "WEB",
    description: null,
    clientId: null,
    status: "active",
    startDate: null,
    targetDate: null,
    color: null,
    icon: null,
    hourlyRate: null,
    order: 0,
    nextNumber: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

describe("ArchiveProject", () => {
  let repo: InMemoryProjectRepository;
  let sut: ArchiveProject;

  beforeEach(() => {
    repo = new InMemoryProjectRepository();
    sut = new ArchiveProject({
      projectRepository: repo as unknown as ProjectRepository,
    });
  });

  test("it moves the project to canceled", async () => {
    repo.rows.push(project());

    const result = await sut.execute({
      userId: USER_ID,
      projectId: repo.rows[0]!.id,
    });

    expect(result.status).toBe("canceled");
  });

  test("it does not delete the project", async () => {
    repo.rows.push(project());

    await sut.execute({ userId: USER_ID, projectId: repo.rows[0]!.id });

    expect(repo.rows.length).toBe(1);
    expect(repo.rows[0]!.deletedAt).toBeNull();
  });

  test("it answers not found when the project does not exist", async () => {
    await expect(
      sut.execute({
        userId: USER_ID,
        projectId: "00000000-0000-0000-0000-000000000009",
      }),
    ).rejects.toThrow(ProjectNotFound);
  });
});
