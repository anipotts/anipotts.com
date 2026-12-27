// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHidePrivate } from "../../lib/hide-private";
import { tile } from "../workspace/board.fixture";
import { CareerWorkspace } from "./CareerWorkspace";

const csrf = "/api/editorial/csrf";
const issuance = "/api/private-reader/career-credential";
let root: Root;
let host: HTMLElement;
let rejected: boolean;
let stall: boolean;
let reads: number;

function screenWidth(px: number) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: px >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  screenWidth(390);
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const deadline = new AbortController();
    setTimeout(() => deadline.abort(), ms);
    return deadline.signal;
  });
  reads = 0;
  rejected = false;
  stall = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === csrf) return Response.json({ csrf: "synthetic" });
      if (input === issuance) {
        if (stall) {
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(new Error("Timeout")),
              { once: true },
            );
          });
        }
        return Response.json({
          credential: "synthetic",
          scope: ["career:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      }
      reads++;
      if (rejected)
        return Response.json({ error: "forbidden" }, { status: 403 });
      return Response.json({
        version: "career_v1",
        updatedAt: new Date().toISOString(),
        day: "2026-12-03",
        submitted: 15,
        tracker: "synthetic-career-tracker",
        attention: [
          {
            company: "Example",
            role: "Engineer",
            action: "Check the invite",
            due: null,
            practice: "",
          },
        ],
      });
    }),
  );
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => setHidePrivate(false));
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function render() {
  await act(async () => root.render(<CareerWorkspace enabled />));
}

async function retry() {
  await act(async () =>
    host.querySelector<HTMLButtonElement>(".next-step-main")!.click(),
  );
}

it("clears due items after access is refused", async () => {
  await render();
  expect(host.textContent).toContain("Check the invite");
  rejected = true;
  await act(async () => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
  expect(host.textContent).not.toContain("Check the invite");
  expect(host.innerHTML).not.toContain("synthetic-career-tracker");
  expect(host.textContent).toContain("The tracker is unavailable");
});

it("leads with the next step on a phone, then today's count", async () => {
  await render();
  const card = host.querySelector(".board-cell")!;
  expect(card.querySelector("h2")?.textContent).toBe("Check the invite");
  expect(card.textContent).toContain("Example, Engineer");
  expect(tile(host, "Applications").getAttribute("href")).toMatch(
    /synthetic-career-tracker\/edit$/,
  );
  expect(host.textContent).toContain("Nothing else is due");
});

it("retries after credential issuance reaches its deadline", async () => {
  stall = true;
  await render();
  await act(async () => vi.advanceTimersByTimeAsync(10_001));
  expect(host.textContent).toContain("The tracker is unavailable");
  stall = false;
  await retry();
  expect(host.textContent).toContain("Check the invite");
});

it("stays open without interaction, and loads again after time away", async () => {
  await render();
  await act(async () => vi.advanceTimersByTimeAsync(20 * 60 * 1000));
  expect(host.textContent).toContain("Check the invite");
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const change = () =>
    act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
  await change();
  // A phone stops the page's timers while it is away.
  vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
  hidden.mockReturnValue(false);
  const before = reads;
  await change();
  expect(reads).toBeGreaterThan(before);
  expect(host.textContent).toContain("Check the invite");
});

it("reads nothing while hidden, and reads again once shown", async () => {
  await render();
  const before = reads;
  await act(async () => setHidePrivate(true));
  await act(async () => vi.advanceTimersByTimeAsync(6 * 60_000));
  expect(reads).toBe(before);
  expect(host.textContent).not.toContain("Check the invite");
  expect(host.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(3);
  await act(async () => setHidePrivate(false));
  expect(reads).toBe(before + 1);
  expect(host.textContent).toContain("Check the invite");
});

describe("with room for the spreadsheet", () => {
  const frame = () => host.querySelector("iframe");

  beforeEach(() => screenWidth(1280));
  afterEach(() => setHidePrivate(false));

  it("shows the tracker itself in place of the summary", async () => {
    await render();
    expect(frame()?.src).toBe(
      "https://docs.google.com/spreadsheets/d/synthetic-career-tracker/edit?rm=minimal",
    );
    expect(host.textContent).not.toContain("Check the invite");
  });

  it("keeps the same frame through a long edit", async () => {
    await render();
    const before = frame();
    await act(async () => vi.advanceTimersByTimeAsync(20 * 60 * 1000));
    expect(before).not.toBeNull();
    expect(frame()).toBe(before);
  });

  it("takes the tracker away after access is refused", async () => {
    await render();
    expect(frame()).not.toBeNull();
    rejected = true;
    await act(async () => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
    expect(frame()).toBeNull();
  });

  it("never loads the tracker while private content is hidden", async () => {
    await render();
    expect(frame()).not.toBeNull();
    const before = reads;
    await act(async () => setHidePrivate(true));
    await act(async () => vi.advanceTimersByTimeAsync(6 * 60_000));
    expect(reads).toBe(before);
    expect(frame()).toBeNull();
    expect(host.innerHTML).not.toContain("synthetic-career-tracker");
  });

  it("falls back to the summary's notice when the reader never answers", async () => {
    stall = true;
    await render();
    await act(async () => vi.advanceTimersByTimeAsync(10_001));
    expect(frame()).toBeNull();
    expect(host.textContent).toContain("The tracker is unavailable");
  });
});

it("draws both sizes on the server, so a phone never starts on the spreadsheet", () => {
  const page = new DOMParser().parseFromString(
    renderToString(<CareerWorkspace enabled />),
    "text/html",
  );
  expect(page.querySelector(".career-wide .career-tracker")).not.toBeNull();
  expect(page.querySelector(".career-narrow .next-step")).not.toBeNull();
  expect(page.querySelector(".career-narrow .career-tracker")).toBeNull();
});
