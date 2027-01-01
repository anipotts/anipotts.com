import { strictReaders } from "./strict-json";

export const groups = {
  project: "Projects",
  operations: "Operations",
  experiment: "Experiments",
} as const;
export const modes = {
  autonomous: "Autonomous",
  on_request: "On request",
  coach: "Coach only",
  reminder: "Remind me",
  unreviewed: "Needs review",
} as const;

export type Pickup = {
  id: string;
  name: string;
  group: keyof typeof groups;
  mode: keyof typeof modes;
  scope?: string;
  next?: string;
  repo?: string;
  issue?: number;
  pr?: number;
};

const fail = (): never => {
  throw new Error("Invalid project list");
};
const { fields, matching, time } = strictReaders("projects", fail);
const text = (value: unknown) =>
  value === undefined ? undefined : matching(value, /^[^\p{Cc}]{1,512}$/u);
const number = (value: unknown) =>
  value === undefined
    ? undefined
    : typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? value
      : fail();

/** Accept only structured data. Destinations are built here, never supplied URLs. */
export function parseProjects(value: unknown) {
  const keys = Object.keys(groups) as Pickup["group"][];
  const list = fields(value, ["version", "updatedAt", ...keys]);
  if (list.version !== "projects_v1") fail();
  const seen = new Set<string>();
  const rows: Pickup[] = [];
  for (const group of keys) {
    const items = list[group];
    if (!Array.isArray(items) || items.length > 128) return fail();
    for (const item of items) {
      const row = fields(
        item,
        ["id", "mode"],
        ["name", "next", "scope", "repo", "pr", "issue"],
      );
      const id = matching(row.id, PROJECT_ID);
      if (
        seen.has(id) ||
        typeof row.mode !== "string" ||
        !Object.hasOwn(modes, row.mode)
      )
        fail();
      seen.add(id);
      const repo =
        row.repo === undefined
          ? undefined
          : matching(
              row.repo,
              /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_][a-zA-Z0-9._-]{0,99}$/,
            );
      if (!repo && (row.issue !== undefined || row.pr !== undefined)) fail();
      rows.push({
        id,
        group,
        mode: row.mode as Pickup["mode"],
        name: text(row.name) ?? id,
        repo,
        next: text(row.next),
        scope: text(row.scope),
        pr: number(row.pr),
        issue: number(row.issue),
      });
    }
  }
  return { updatedAt: time(list.updatedAt), rows };
}
export type ProjectList = ReturnType<typeof parseProjects>;

export const PROJECT_ID = /^[a-z0-9][a-z0-9.-]{0,79}$/;
export const decisionStatus = {
  ready: "Needs your input",
  none: "No open question found",
  partial: "Only some questions could be checked",
  inactive: "This project is inactive",
  unregistered: "No connected repository",
  unavailable: "Couldn’t check for questions",
} as const;

export function parseDecision(value: unknown, id: string) {
  const row = fields(
    value,
    ["version", "updatedAt", "id", "status"],
    ["next", "issue", "pr"],
  );
  if (
    row.version !== "project_decision_v1" ||
    row.id !== id ||
    typeof row.status !== "string" ||
    !Object.hasOwn(decisionStatus, row.status)
  )
    fail();
  const issue = number(row.issue),
    pr = number(row.pr),
    next = text(row.next);
  if (
    row.status === "ready"
      ? !next?.trim() || Boolean(issue) === Boolean(pr)
      : next || issue || pr
  )
    fail();
  return {
    status: row.status as keyof typeof decisionStatus,
    updatedAt: time(row.updatedAt),
    issue,
    pr,
    next,
  };
}
