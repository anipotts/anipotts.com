import { expect, it, vi } from "vitest";
import { adminRoute } from "./admin-routes";
import { createPrivateReaderSession } from "./private-reader-client";
import { PRIVATE_READER_ORIGIN } from "./private-reader-fetch";
import {
  createOpsStatusController,
  OPS_CREDENTIAL_ENDPOINT,
} from "./ops-reader";
import { parseDecision, parseProjects } from "./ops-projects";

const project = {
  id: "tools",
  name: "Tools",
  mode: "on_request",
  repo: "example/tools",
  issue: 1,
};
const example = {
  version: "projects_v1",
  updatedAt: "2026-12-29T17:20:00Z",
  project: [project],
  operations: [{ id: "jobs", mode: "autonomous", scope: "Check the tracker." }],
  experiment: [],
};

it("opens Projects and its legacy link separately from the content library", () => {
  expect(adminRoute(new URL("https://admin.example/"))).toEqual({
    view: "overview",
  });
  expect(adminRoute(new URL("https://admin.example/projects"))).toEqual({
    view: "pickup",
  });
  expect(
    adminRoute(new URL("https://admin.example/content/projects")),
  ).toBeNull();
  expect(adminRoute(new URL("https://admin.example/?pickup=1"))).toEqual({
    view: "pickup",
  });
  expect(adminRoute(new URL("https://admin.example/?pickup=0"))).toEqual({
    view: "overview",
  });
});

it("reads each mode independently and leaves missing actions absent", () => {
  const { rows } = parseProjects(example);
  expect(rows[0]).toMatchObject({ ...project, group: "project" });
  expect(rows[1]?.repo).toBeUndefined();
  expect(rows[1]?.group).toBe("operations");
});

it.each([
  { mode: "silent" },
  { mode: "constructor" },
  { repo: "example/tools/extra" },
  { repo: "https://example.com" },
  { repo: undefined },
  { issue: 0 },
  { pr: 2.1 },
  { name: "a".repeat(513) },
  { scope: "one\ntwo" },
])("rejects invalid fields without printing values", (change) => {
  expect(() =>
    parseProjects({ ...example, project: [{ ...project, ...change }] }),
  ).toThrow("Invalid project list");
});

it("rejects duplicate ids, unsupported versions and missing groups", () => {
  for (const change of [
    { operations: [project] },
    { version: "projects_v2" },
    { experiment: null },
    { updatedAt: "yesterday" },
  ])
    expect(() => parseProjects({ ...example, ...change })).toThrow(
      "Invalid project list",
    );
});

async function harness(scopes: string[], response: Response) {
  const session = createPrivateReaderSession({
    endpoint: OPS_CREDENTIAL_ENDPOINT,
    csrf: async () => "synthetic",
    fetch: async () =>
      Response.json({
        credential: "synthetic",
        scope: scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
  });
  await session.start();
  const transport = vi.fn(async () => response);
  const controller = createOpsStatusController({ session, fetch: transport });
  return { transport, controller, session };
}

it("uses the shared ops reader and sends no query or ambient credential", async () => {
  const { transport, controller } = await harness(
    ["ops:read"],
    Response.json(example),
  );
  try {
    const list = await controller.projects(new AbortController().signal);
    expect(list.rows).toHaveLength(2);
    expect(transport).toHaveBeenCalledWith(
      PRIVATE_READER_ORIGIN + "/v1/ops/projects",
      expect.objectContaining({
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      }),
    );
  } finally {
    controller.dispose();
  }
});

it("refuses an unrelated scope before reading or sending", async () => {
  const { transport, controller } = await harness(
    ["career:read"],
    Response.json(example),
  );
  try {
    await expect(
      controller.projects(new AbortController().signal),
    ).rejects.toMatchObject({ status: 403 });
    expect(transport).not.toHaveBeenCalled();
  } finally {
    controller.dispose();
  }
});

it("bounds a project reply independently of the advertised size", async () => {
  const { controller } = await harness(
    ["ops:read"],
    Response.json({ ...example, extra: "x".repeat(65536) }),
  );
  try {
    await expect(
      controller.projects(new AbortController().signal),
    ).rejects.toThrow();
  } finally {
    controller.dispose();
  }
});

const answer = {
  version: "project_decision_v1",
  id: "tools",
  updatedAt: "2027-01-01T20:50:00+00:00",
  status: "ready",
  next: "Which study?",
  issue: 42,
};

it("reads one decision only for the selected project with the ops credential", async () => {
  const { transport, controller } = await harness(
    ["ops:read"],
    Response.json(answer),
  );
  const request = new AbortController();
  try {
    await expect(
      controller.decision("tools", request.signal),
    ).resolves.toMatchObject({ issue: 42, next: answer.next });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      PRIVATE_READER_ORIGIN + "/v1/ops/projects/tools/decision",
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      }),
    );
    request.abort();
    await expect(
      controller.decision("tools", request.signal),
    ).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
  } finally {
    controller.dispose();
  }
});

it("keeps partial, empty and unavailable distinct, and links one verified record", () => {
  const { issue, next, ...base } = answer;
  for (const status of [
    "none",
    "partial",
    "inactive",
    "unregistered",
    "unavailable",
  ]) {
    expect(parseDecision({ ...base, status }, "tools").status).toEqual(status);
  }
  expect(parseDecision({ ...base, next, pr: issue }, "tools").pr).toEqual(
    issue,
  );
  for (const change of [
    { version: "v2" },
    { id: "jobs" },
    { status: "none" },
    { status: "unknown" },
    { issue: 0 },
    { pr: 7 },
    { next: " " },
    { next: "two\nlines" },
    { updatedAt: "yesterday" },
  ])
    expect(() => parseDecision({ ...answer, ...change }, "tools")).toThrow(
      "Invalid project list",
    );
});

it("rejects wrong scope, invalid ids and oversized replies", async () => {
  for (const [scope, id, sends] of [
    ["career:read", "tools", 0],
    ["ops:read", "wrong id", 0],
    ["ops:read", "tools", 1],
  ] as const) {
    const { controller, transport } = await harness(
      [scope],
      Response.json({ ...answer, extra: "x".repeat(4096) }),
    );
    try {
      await expect(
        controller.decision(id, new AbortController().signal),
      ).rejects.toThrow();
      expect(transport).toHaveBeenCalledTimes(sends);
    } finally {
      controller.dispose();
    }
  }
});
