// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setHidePrivate } from "../../lib/hide-private";
import { NEXT_STEP_PATH, adminRoute } from "../../lib/admin-routes";
import { dayKey } from "../workspace/format";
import { AdminOverview } from "../overview/AdminOverview";
import { tileText } from "../workspace/board.fixture";
import { CareerSnapshotProvider } from "./career-snapshot";
import { StepPage } from "./StepPage";
import { chooseStep, stepDue, stepTitle } from "./next-step";

let root: Root;
let host: HTMLElement;
let refused: boolean;
let attention: object[];
let upNext: unknown;
let reads: number;

const step = (action: string, due: string | null = "2026-01-02") => ({
  company: "Example Labs",
  role: "Engineer",
  action,
  due,
  practice: "",
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  refused = false;
  reads = 0;
  upNext = undefined;
  attention = [
    step("Send the follow-up. They answered on Friday."),
    step("Finish the test"),
    step("Book the call", null),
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
      reads++;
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
  act(() => chooseStep(null));
  act(() => setHidePrivate(false));
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const overview = (
  <AdminOverview enabled={false} dataEnabled={false} careerEnabled />
);
const show = async (page: ReactNode = overview) => {
  await act(async () =>
    root.render(
      <CareerSnapshotProvider enabled wanted>
        {page}
      </CareerSnapshotProvider>,
    ),
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};
const card = () => host.querySelector<HTMLElement>(".next-step")!;
const title = () => card().querySelector("h2")!.textContent;
const button = (name: string) =>
  [...card().querySelectorAll<HTMLElement>("a, button")].find(
    (each) => each.textContent === name,
  )!;

it("leads Overview with the step, whose it is and when it is due", async () => {
  await show();
  expect(title()).toBe("Send the follow-up");
  expect(card().textContent).toContain("Example Labs, Engineer");
  expect(card().textContent).toContain("Overdue, was due");
  expect(card().textContent).toContain("1 of 3");
  expect(card().textContent).toContain("Then: Finish the test");
  expect(button("Open").getAttribute("href")).toBe(NEXT_STEP_PATH);
  expect(tileText(host, "Career")).toBe("4 of 15sent today");
});

it("keeps the step Later moved to on its own page, without another read", async () => {
  await show();
  await act(async () => button("Later").click());
  expect(title()).toBe("Finish the test");
  await show(<StepPage enabled />);
  expect(title()).toBe("Finish the test");
  expect(reads).toBe(1);
  expect(button("Open tracker").getAttribute("href")).toContain(
    "synthetic-career-tracker",
  );
});

it("shows the whole note, and puts a later step on the card", async () => {
  await show(<StepPage enabled />);
  expect(host.querySelector(".board-note")!.textContent).toContain(
    "They answered on Friday.",
  );
  const rows = [
    ...host.querySelectorAll<HTMLElement>("tbody .workspace-row-link"),
  ];
  expect(rows.map((row) => row.textContent)).toEqual([
    "Finish the test",
    "Book the call",
  ]);
  await act(async () => rows[1]!.click());
  expect(title()).toBe("Book the call");
  expect(card().textContent).toContain("No date");
  // The row is gone from the list, so focus goes with the step.
  expect(document.activeElement).toBe(card());
});

it("reads nothing and shows no step, company or count while hidden", async () => {
  setHidePrivate(true);
  await show();
  expect(reads).toBe(0);
  for (const words of ["follow-up", "Example Labs", "of 15"])
    expect(host.innerHTML).not.toContain(words);
  await act(async () => setHidePrivate(false));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(title()).toBe("Send the follow-up");
});

it("tells an empty tracker from one it could not read", async () => {
  attention = [];
  await show();
  expect(title()).toBe("Nothing is due");
  act(() => root.unmount());
  root = createRoot(host);
  refused = true;
  await show();
  expect(title()).toBe("The tracker is unavailable");
  expect(tileText(host, "Career")).toBe("Tracker unavailable");
  refused = false;
  attention = [step("Back again")];
  await act(async () => button("Try again").click());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(title()).toBe("Back again");
});

it("takes missed steps, then the ones ahead, when the reader sends both", async () => {
  upNext = {
    overdue: [step("Missed")],
    upcoming: [step("Ahead", "2999-01-02")],
  };
  await show();
  expect(title()).toBe("Missed");
  await act(async () => button("Later").click());
  expect(title()).toBe("Ahead");
});

it("tells repeats of one step apart by their date, and skips a true copy", async () => {
  const again = (due: string) => step("Follow up", due);
  upNext = {
    overdue: [again("2026-12-01"), again("2026-12-01")],
    upcoming: [again("2026-12-09"), step("Last", "2026-12-10")],
  };
  await show();
  expect(card().textContent).toContain("1 of 3");
  await act(async () => button("Later").click());
  expect(card().textContent).toContain("2 of 3");
  await act(async () => button("Later").click());
  expect(title()).toBe("Last");
});

it.each([
  ["a missing list", { overdue: [] }],
  ["a step with no date", { overdue: [], upcoming: [step("Undated", null)] }],
])("keeps the three earliest steps for %s", async (_, value) => {
  upNext = value;
  await show();
  expect(title()).toBe("Send the follow-up");
});

it("gives the card a heading that fits and says when it is due", () => {
  expect(stepTitle("Send it.")).toBe("Send it.");
  expect(stepTitle("Send the follow-up. Then wait.")).toBe(
    "Send the follow-up",
  );
  expect(
    stepTitle(
      "Send the take home, the write-up is the only part left and it needs a link",
    ),
  ).toBe("Send the take home");
  expect(stepTitle(" ")).toBe("No next step recorded");
  const now = Date.parse("2026-12-03T17:00:00Z");
  expect(stepDue("2026-12-03", now)).toBe("Due today");
  expect(stepDue("2026-12-04", now)).toBe("Due tomorrow");
  expect(stepDue("2026-12-02", now)).toBe("Overdue, was due yesterday");
  expect(stepDue(null, now)).toBe("No date");
});

it("has an address of its own inside Career", () => {
  const at = (path: string) =>
    adminRoute(new URL(path, "https://admin.invalid"));
  expect(at(NEXT_STEP_PATH)).toEqual({ view: "step" });
  expect(at("/career")).toEqual({ view: "career" });
});
