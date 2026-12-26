import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cleanupAuthTables } from "../../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../../infrastructure/kysely/test-db";
import {
  describeIntegration,
  openTestDatabase,
} from "../../infrastructure/kysely/test-db.helper";
import { createAppFetch } from "../composition-root";

/**
 * Integration test of the projects namespace (`/rpc/projects/*`).
 *
 * It runs against a real database with a real session, the way
 * `apps/api/src/http/time/timer-routes.integration.test.ts` does: the
 * assertions are about the wire (the path, the envelope, the codes), not
 * about the internals.
 *
 * What is covered:
 * - the seven procedures of PRD-v5 §12.3 answer on `/rpc/projects/*`;
 * - the key is normalised to uppercase and it is unique per user;
 * - `archive` moves the project to `canceled` and `remove` soft-deletes it;
 * - a project without client, dates, colour, icon or rate is a valid
 *   project (the rate is resolved by cascade, D-v5-8);
 * - the money travels as a string.
 */

const databaseUrl = resolveTestDatabaseUrl();

const fixedOtpGenerator = {
  generate(): string {
    return "041283";
  },
};

interface OrpcEnvelope<T> {
  json: T;
}

interface ProjectWire {
  proj_id: string;
  proj_name: string;
  proj_key: string;
  proj_description: string | null;
  proj_clie_id: string | null;
  proj_status: "planned" | "active" | "paused" | "completed" | "canceled";
  proj_start_date: string | null;
  proj_target_date: string | null;
  proj_color: string | null;
  proj_icon: string | null;
  proj_hourly_rate: string | null;
  proj_order: number;
  proj_next_number: number;
  proj_created_at: string;
  proj_updated_at: string;
}

describeIntegration("projects HTTP endpoints (integration)", () => {
  let fetchApp: (request: Request) => Promise<Response>;
  let sessionCookie = "";

  function post(path: string, body: unknown, cookie = sessionCookie) {
    return fetchApp(
      new Request(`http://test${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ json: body }),
      }),
    );
  }

  async function createProject(input: Record<string, unknown>) {
    const response = await post("/rpc/projects/create", input);
    expect(response.status).toBe(200);
    const body = (await response.json()) as OrpcEnvelope<ProjectWire>;
    return body.json;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    fetchApp = createAppFetch(
      { DATABASE_URL: databaseUrl, SESSION_COOKIE_SECURE: "false" },
      { otpGenerator: fixedOtpGenerator },
    );

    const email = `projects-http-${Date.now()}@example.com`;
    await post("/rpc/auth/requestOtp", { email }, "");
    const verifyRes = await post(
      "/rpc/auth/verifyOtp",
      { email, code: "041283" },
      "",
    );
    expect(verifyRes.status).toBe(200);
    const setCookie = verifyRes.headers.get("Set-Cookie") ?? "";
    const match = /crm_session=([^;]+)/.exec(setCookie);
    expect(match).toBeDefined();
    sessionCookie = `crm_session=${match![1]}`;
  });

  afterAll(async () => {
    const db = await openTestDatabase();
    await db.deleteFrom("project").execute();
    await cleanupAuthTables(db);
    await db.destroy();
  });

  test("create devuelve el proyecto completo", async () => {
    const project = await createProject({
      proj_name: "Web",
      proj_key: "web",
    });

    expect(project.proj_id).toBeString();
    // The key is normalised: it is the prefix of the task identifiers.
    expect(project.proj_key).toBe("WEB");
    expect(project.proj_name).toBe("Web");
    expect(project.proj_status).toBe("planned");
    // A project without client, dates, colour, icon or rate is a valid one.
    expect(project.proj_clie_id).toBeNull();
    expect(project.proj_description).toBeNull();
    expect(project.proj_start_date).toBeNull();
    expect(project.proj_target_date).toBeNull();
    expect(project.proj_color).toBeNull();
    expect(project.proj_icon).toBeNull();
    expect(project.proj_hourly_rate).toBeNull();
    // The counter of the task identifiers starts at 1 and is not touched here.
    expect(project.proj_next_number).toBe(1);
  });

  test("create guarda la tarifa como string y las fechas como YYYY-MM-DD", async () => {
    const project = await createProject({
      proj_name: "Cliente grande",
      proj_key: "BIG",
      proj_hourly_rate: "12.5",
      proj_start_date: "2026-01-15",
      proj_target_date: "2026-03-31",
      proj_color: "data-blue",
      proj_icon: "globe",
      proj_description: "El proyecto grande",
    });

    expect(project.proj_hourly_rate).toBe("12.5000");
    expect(project.proj_start_date).toBe("2026-01-15");
    expect(project.proj_target_date).toBe("2026-03-31");
    expect(project.proj_color).toBe("data-blue");
    expect(project.proj_icon).toBe("globe");
    expect(project.proj_description).toBe("El proyecto grande");
  });

  test("list devuelve los proyectos del usuario y el search filtra", async () => {
    await createProject({ proj_name: "Buscable Alfa", proj_key: "ALFA" });
    await createProject({ proj_name: "Buscable Beta", proj_key: "BETA" });

    const all = await post("/rpc/projects/list", {});
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as OrpcEnvelope<ProjectWire[]>;
    expect(allBody.json.length).toBeGreaterThanOrEqual(2);

    const filtered = await post("/rpc/projects/list", { proj_search: "alfa" });
    const filteredBody = (await filtered.json()) as OrpcEnvelope<ProjectWire[]>;
    expect(filteredBody.json.length).toBe(1);
    expect(filteredBody.json[0]?.proj_key).toBe("ALFA");
  });

  test("list filtra por estado", async () => {
    const project = await createProject({
      proj_name: "Para archivar",
      proj_key: "ARCH",
    });

    const planned = await post("/rpc/projects/list", {
      proj_status: "planned",
    });
    const plannedBody = (await planned.json()) as OrpcEnvelope<ProjectWire[]>;
    expect(plannedBody.json.some((p) => p.proj_id === project.proj_id)).toBe(
      true,
    );

    const completed = await post("/rpc/projects/list", {
      proj_status: "completed",
    });
    const completedBody = (await completed.json()) as OrpcEnvelope<ProjectWire[]>;
    expect(completedBody.json.some((p) => p.proj_id === project.proj_id)).toBe(
      false,
    );
  });

  test("get devuelve el proyecto y un id desconocido responde 404", async () => {
    const project = await createProject({
      proj_name: "Consultable",
      proj_key: "CONS",
    });

    const found = await post("/rpc/projects/get", { proj_id: project.proj_id });
    expect(found.status).toBe(200);
    const foundBody = (await found.json()) as OrpcEnvelope<ProjectWire>;
    expect(foundBody.json.proj_key).toBe("CONS");

    const missing = await post("/rpc/projects/get", {
      proj_id: "01943f20-7c73-7d20-9471-0e4b5f0d3aff",
    });
    expect(missing.status).toBe(404);
    const missingBody = (await missing.json()) as {
      defined: boolean;
      code: string;
    };
    expect(missingBody.defined).toBe(true);
    expect(missingBody.code).toBe("PROJECT_NOT_FOUND");
  });

  test("update cambia los campos y deja los demás como estaban", async () => {
    const project = await createProject({
      proj_name: "Original",
      proj_key: "ORIG",
      proj_description: "La descripción",
    });

    const updated = await post("/rpc/projects/update", {
      proj_id: project.proj_id,
      proj_name: "Renombrado",
      proj_description: null,
    });
    expect(updated.status).toBe(200);
    const body = (await updated.json()) as OrpcEnvelope<ProjectWire>;
    expect(body.json.proj_name).toBe("Renombrado");
    // `null` clears the field, absent leaves it alone.
    expect(body.json.proj_description).toBeNull();
    expect(body.json.proj_key).toBe("ORIG");
    expect(body.json.proj_status).toBe("planned");
  });

  test("update no acepta la clave", async () => {
    const project = await createProject({
      proj_name: "Con clave fija",
      proj_key: "FIJA",
    });

    const response = await post("/rpc/projects/update", {
      proj_id: project.proj_id,
      proj_key: "OTRA",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("VALIDATION_ERROR");
  });

  test("archive pasa el proyecto a canceled y lo conserva", async () => {
    const project = await createProject({
      proj_name: "Se archiva",
      proj_key: "ARCA",
    });

    const archived = await post("/rpc/projects/archive", {
      proj_id: project.proj_id,
    });
    expect(archived.status).toBe(200);
    const body = (await archived.json()) as OrpcEnvelope<ProjectWire>;
    expect(body.json.proj_status).toBe("canceled");

    // The project is still there: archiving deletes nothing.
    const found = await post("/rpc/projects/get", {
      proj_id: project.proj_id,
    });
    expect(found.status).toBe(200);
  });

  test("remove borra el proyecto y libera su clave", async () => {
    const project = await createProject({
      proj_name: "Se borra",
      proj_key: "BORRA",
    });

    const removed = await post("/rpc/projects/remove", {
      proj_id: project.proj_id,
    });
    expect(removed.status).toBe(200);
    const body = (await removed.json()) as OrpcEnvelope<{ ok: boolean }>;
    expect(body.json.ok).toBe(true);

    const found = await post("/rpc/projects/get", {
      proj_id: project.proj_id,
    });
    expect(found.status).toBe(404);

    // The unique index only covers the projects that are not deleted, so the
    // key of a deleted project is free again.
    const recreated = await createProject({
      proj_name: "Reaparece",
      proj_key: "BORRA",
    });
    expect(recreated.proj_key).toBe("BORRA");
  });

  test("una clave tomada responde 409 PROJECT_KEY_TAKEN", async () => {
    await createProject({ proj_name: "Dueña de la clave", proj_key: "UNICA" });

    const same = await post("/rpc/projects/create", {
      proj_name: "Otra",
      proj_key: "UNICA",
    });
    expect(same.status).toBe(409);
    const sameBody = (await same.json()) as {
      defined: boolean;
      code: string;
    };
    expect(sameBody.defined).toBe(true);
    expect(sameBody.code).toBe("PROJECT_KEY_TAKEN");

    // The uniqueness does not care about the case: the key is normalised.
    const otherCase = await post("/rpc/projects/create", {
      proj_name: "Otra",
      proj_key: "unica",
    });
    expect(otherCase.status).toBe(409);
  });

  test("una clave con un formato inválido responde 400", async () => {
    const response = await post("/rpc/projects/create", {
      proj_name: "Mal formada",
      proj_key: "W1",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("VALIDATION_ERROR");
  });

  test("reorder cambia el orden de los proyectos", async () => {
    const first = await createProject({
      proj_name: "Reordenable uno",
      proj_key: "REOA",
    });
    const second = await createProject({
      proj_name: "Reordenable dos",
      proj_key: "REOB",
    });

    const response = await post("/rpc/projects/reorder", [
      { proj_id: second.proj_id, proj_order: 0 },
      { proj_id: first.proj_id, proj_order: 1 },
    ]);
    expect(response.status).toBe(200);
    const body = (await response.json()) as OrpcEnvelope<ProjectWire[]>;
    expect(body.json).toHaveLength(2);
    expect(body.json[0]?.proj_id).toBe(second.proj_id);
    expect(body.json[0]?.proj_order).toBe(0);
    expect(body.json[1]?.proj_id).toBe(first.proj_id);
    expect(body.json[1]?.proj_order).toBe(1);
  });

  test("update, archive y remove de un proyecto inexistente responden 404", async () => {
    const missing = "01943f20-7c73-7d20-9471-0e4b5f0d3aff";

    for (const procedure of ["update", "archive", "remove"]) {
      const response = await post(`/rpc/projects/${procedure}`, {
        proj_id: missing,
      });
      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("PROJECT_NOT_FOUND");
    }
  });

  test("sin sesión, el namespace responde 401", async () => {
    const response = await post("/rpc/projects/list", {}, "");
    expect(response.status).toBe(401);
    const body = (await response.json()) as {
      defined: boolean;
      code: string;
    };
    expect(body.defined).toBe(true);
    expect(body.code).toBe("UNAUTHORIZED");
  });

  test("el namespace vive bajo `/rpc/projects/*`", async () => {
    const response = await post("/rpc/projects/list", {});
    expect(response.status).toBe(200);
  });
});
