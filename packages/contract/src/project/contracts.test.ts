import { describe, expect, test } from "bun:test";
import { rootContract } from "../index";
import {
  createProjectInputSchema,
  listProjectsInputSchema,
  projectKeySchema,
  projectStatusSchema,
  updateProjectInputSchema,
} from "./contracts";

/**
 * The wire of the projects context (PRD-v5 §8.1, §12.3).
 *
 * What is pinned here is the shape the rest of the product depends on:
 * the format of the key (it becomes the prefix of the task identifier,
 * D-v5-6), the closed set of statuses, and the difference between "absent"
 * and "null" in an update.
 */
describe("project key", () => {
  test("it normalises to uppercase and trims", () => {
    expect(projectKeySchema.parse("  web  ")).toBe("WEB");
  });

  test("it accepts 2 to 5 letters", () => {
    expect(projectKeySchema.parse("AB")).toBe("AB");
    expect(projectKeySchema.parse("ABCDE")).toBe("ABCDE");
  });

  test("it rejects one letter, six letters, digits and dashes", () => {
    expect(projectKeySchema.safeParse("A").success).toBe(false);
    expect(projectKeySchema.safeParse("ABCDEF").success).toBe(false);
    expect(projectKeySchema.safeParse("WEB2").success).toBe(false);
    expect(projectKeySchema.safeParse("WEB-2").success).toBe(false);
  });
});

describe("project status", () => {
  test("it is the closed set of PRD-v5 §8.1", () => {
    for (const status of [
      "planned",
      "active",
      "paused",
      "completed",
      "canceled",
    ]) {
      expect(projectStatusSchema.safeParse(status).success).toBe(true);
    }
    expect(projectStatusSchema.safeParse("archived").success).toBe(false);
  });
});

describe("create project input", () => {
  test("it accepts a project without client, dates, colour, icon or rate", () => {
    const parsed = createProjectInputSchema.parse({
      proj_name: "Web",
      proj_key: "web",
    });

    expect(parsed.proj_name).toBe("Web");
    expect(parsed.proj_key).toBe("WEB");
    expect(parsed.proj_clie_id).toBeUndefined();
    expect(parsed.proj_hourly_rate).toBeUndefined();
  });

  test("it accepts a null rate and a zero rate", () => {
    expect(
      createProjectInputSchema.parse({
        proj_name: "Web",
        proj_key: "WEB",
        proj_hourly_rate: null,
      }).proj_hourly_rate,
    ).toBeNull();
    expect(
      createProjectInputSchema.parse({
        proj_name: "Web",
        proj_key: "WEB",
        proj_hourly_rate: "0",
      }).proj_hourly_rate,
    ).toBe("0");
  });

  test("it rejects a rate that is not a decimal string", () => {
    expect(
      createProjectInputSchema.safeParse({
        proj_name: "Web",
        proj_key: "WEB",
        proj_hourly_rate: "12.5.1",
      }).success,
    ).toBe(false);
  });
});

describe("update project input", () => {
  test("it does not accept the key", () => {
    const parsed = updateProjectInputSchema.safeParse({
      proj_id: "11111111-1111-4111-8111-111111111111",
      proj_key: "NEW",
    });

    expect(parsed.success).toBe(false);
  });

  test("it tells absent from null", () => {
    const absent = updateProjectInputSchema.parse({
      proj_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(absent.proj_description).toBeUndefined();

    const cleared = updateProjectInputSchema.parse({
      proj_id: "11111111-1111-4111-8111-111111111111",
      proj_description: null,
    });
    expect(cleared.proj_description).toBeNull();
  });
});

describe("list projects input", () => {
  test("the search defaults to empty and the status is optional", () => {
    const parsed = listProjectsInputSchema.parse({});
    expect(parsed.proj_search).toBe("");
    expect(parsed.proj_status).toBeUndefined();
  });
});

describe("root contract", () => {
  test("it serves the projects namespace with the seven procedures", () => {
    // The key of the root contract IS the segment of the wire: the
    // frontend sends `["projects", "list"]` (L6).
    expect(Object.keys(rootContract)).toContain("projects");
    expect(Object.keys(rootContract.projects).sort()).toEqual([
      "archive",
      "create",
      "get",
      "list",
      "remove",
      "reorder",
      "update",
    ]);
  });
});
