// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setHidePrivate } from "../../lib/hide-private";
import { dayKey } from "../workspace/format";
import { unfinished } from "../../lib/overview-inventory";
import { JobSearch } from "./JobSearch";

let root: Root;
let host: HTMLElement;
let refused: boolean;
let attention: object[];
let upNext: unknown;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  refused = false;
  upNext = undefined;
  attention = [
    {
      company: "Example Labs",
      role: "Engineer",
      action: "Send the follow-up",
      due: "2026-01-02",
      practice: "",
    },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (input === "/api/editorial/csrf")
        return Response.json({ csrf: "synthetic" });
      if (input === "/api/private-reader/career-credential")
        return Response.json({
          credential: "synthetic",
          scope: ["career:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      if (refused)
        return Response.json({ error: "forbidden" }, { status: 403 });
      return Response.json({
        version: "career_v1",
        updatedAt: new Date().toISOString(),
        day: dayKey(Date.now()),
        submitted: 4,
        tracker: "synthetic-career-tracker",
        attention,
        upNext,
      });
    }),
  );
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  setHidePrivate(false);
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = async () => {
  await act(async () => root.render(<JobSearch enabled />));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};

it("leads with the step, whose it is, when it is due and today's count", async () => {
  await render();
  const row = host.querySelector("tbody tr")!;
  expect(row.querySelector(".workspace-row-title")?.textContent).toBe(
    "Send the follow-up",
  );
  expect(row.textContent).toContain("Example Labs, Engineer");
  expect(row.querySelector("[data-overdue]")).not.toBeNull();
  expect(row.querySelector("a")?.getAttribute("href")).toBe("/career");
  expect(host.textContent).toContain("4 of 15 applications sent today");
});

it("reads nothing and shows no step, company or count while private content is hidden", async () => {
  setHidePrivate(true);
  await render();
  expect(fetch).not.toHaveBeenCalled();
  expect(host.querySelectorAll("tbody tr")).toHaveLength(3);
  for (const words of ["follow-up", "Example Labs", "of 15"])
    expect(host.innerHTML).not.toContain(words);
  await act(async () => setHidePrivate(false));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(host.textContent).toContain("Send the follow-up");
});

it("tells an empty tracker from one it could not read", async () => {
  attention = [];
  await render();
  expect(host.textContent).toContain("No steps due");
  act(() => root.unmount());
  root = createRoot(host);
  refused = true;
  await render();
  expect(host.textContent).toContain("The tracker is unavailable");
  expect(host.textContent).not.toContain("No steps due");
});

const step = (action: string, due: string | null) => ({
  company: "Example Labs",
  role: "",
  action,
  due,
  practice: "",
});
const steps = () =>
  [...host.querySelectorAll("tbody .workspace-row-title")].map(
    (title) => title.textContent,
  );

it("lists missed steps, then the ones ahead, when the reader sends both", async () => {
  upNext = {
    overdue: [step("Missed", "2026-01-02")],
    upcoming: [step("Ahead", "2999-01-02")],
  };
  await render();
  expect(steps()).toEqual(["Missed", "Ahead"]);
  expect(host.querySelectorAll("[data-overdue]")).toHaveLength(1);
});

it.each([
  ["a missing list", { overdue: [] }],
  ["a step with no date", { overdue: [], upcoming: [step("Undated", null)] }],
])("keeps the three earliest steps for %s", async (_, value) => {
  upNext = value;
  await render();
  expect(steps()).toEqual(["Send the follow-up"]);
});

it("counts drafts and unpublished changes as unfinished, nothing else", () => {
  expect(unfinished({ status: "draft" })).toBe(true);
  expect(unfinished({ status: "published", changesPending: true })).toBe(true);
  for (const status of ["published", "listed", "scheduled", "hidden"])
    expect(unfinished({ status })).toBe(false);
});
