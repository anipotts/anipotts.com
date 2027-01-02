// @vitest-environment jsdom
import { stubResizeObserver } from "../../../test/support/browser-stubs";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import opsSample from "../../fixtures/ops_v1.sample.json";
import opsEvents from "../../fixtures/ops_events_v1.synthetic.json";
import dataFixture from "../../fixtures/data_v1.synthetic.json";
import type { DataFixture } from "../../lib/data-fixture-reader";
import { dataSourcesHref } from "../../lib/data-routes";
import { setHidePrivate } from "../../lib/hide-private";
import { clientNavigate } from "../../lib/client-routes";
import type { OpsStatusController, OpsStatusState } from "../../lib/ops-reader";
import { parseOpsSnapshot } from "../../lib/ops-v1";
import { ObservabilityShell } from "./ObservabilityShell";
import { loadView, viewIsReady } from "./views";

const entry = opsSample.catalog[0]!.id;
let root: Root;
let host: HTMLElement;
const heading = () => host.querySelector("h1")?.textContent;
const go = (href: string) =>
  act(async () => {
    expect(clientNavigate(href), href).toBe(true);
  });
const back = async () => {
  const moved = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  await act(async () => {
    window.history.back();
    await moved;
  });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stubResizeObserver();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({}, { status: 503 })),
  );
  host = document.createElement("main");
  host.id = "astryx-app-shell-main";
  host.scrollTo = ((_: number, top: number) => {
    host.scrollTop = top;
  }) as typeof host.scrollTo;
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function open(path: string) {
  window.history.replaceState(null, "", path);
  await act(async () =>
    root.render(
      <ObservabilityShell
        initialPath={path}
        contentInventoryUrl="/api/editorial/inventory"
        dataEnabled
        enabled
        fixture={opsSample}
        eventsFixture={opsEvents}
        dataFixture={dataFixture as unknown as DataFixture}
      />,
    ),
  );
}

it("loads another page's code on the first click, then draws it in place", async () => {
  await open("/observability/status");
  expect(heading()).toBe("Status");
  expect(viewIsReady("records")).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  await go("/data/records");
  // The old page stays until the new one can be drawn.
  if (!viewIsReady("records")) expect(heading()).toBe("Status");
  await act(async () => loadView("records"));
  expect(heading()).toBe("Records");
  expect(document.title).toBe("Records | Admin");
  await go("/observability/activity");
  expect(heading()).toBe("Activity");
  await back();
  expect(heading()).toBe("Records");
});

it("reads Content only once the overview is shown", async () => {
  await loadView("overview");
  await open("/observability/status");
  await go("/");
  expect(heading()).toBe("Overview");
  expect(
    vi
      .mocked(fetch)
      .mock.calls.filter(([url]) =>
        String(url).includes("/api/editorial/inventory"),
      ),
  ).toHaveLength(1);
});

it("returns to where the page was scrolled on Back, and starts new pages at the top", async () => {
  await open("/observability/status");
  host.scrollTop = 640;
  await go("/observability/activity");
  expect(host.scrollTop).toBe(0);
  host.scrollTop = 90;
  await back();
  expect(heading()).toBe("Status");
  expect(host.scrollTop).toBe(640);
});

it("opens a linked entry, closes it from the sidebar's own link, and leaves cleanly", async () => {
  await open("/observability/activity");
  await go(`/observability/status?entry=${encodeURIComponent(entry)}`);
  expect(host.querySelector(".admin-split-panel")).not.toBeNull();
  await go("/observability/status");
  expect(host.querySelector(".admin-split-panel")).toBeNull();
  await back();
  expect(host.querySelector(".admin-split-panel")).not.toBeNull();
  await back();
  expect(heading()).toBe("Activity");
});

it("returns to a list's own place when its row opened under the same path", async () => {
  await loadView("sources");
  await open("/data/sources");
  const width = window.innerWidth;
  window.innerWidth = 390;
  try {
    host.scrollTop = 640;
    await go(dataSourcesHref("sample-source"));
    host.scrollTop = 90;
    await back();
    expect(host.scrollTop).toBe(640);
  } finally {
    window.innerWidth = width;
  }
});

it("opens nothing when the entry's link was left before the snapshot arrived", async () => {
  let state: OpsStatusState = {
    connection: "connecting",
    snapshot: null,
    checkedAt: null,
    events: null,
    eventsStale: false,
    eventsInitial: "off",
  };
  const listeners = new Set<() => void>();
  const controller = {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {},
    end() {},
    visibilityChanged() {},
    setEventsEnabled() {},
  } as unknown as OpsStatusController;
  const path = `/observability/status?entry=${encodeURIComponent(entry)}`;
  window.history.replaceState(null, "", path);
  await act(async () =>
    root.render(
      <ObservabilityShell
        initialPath={path}
        dataEnabled
        enabled
        controller={controller}
      />,
    ),
  );
  await go("/observability/status");
  await act(async () => {
    state = {
      ...state,
      connection: "connected",
      snapshot: parseOpsSnapshot(opsSample),
      checkedAt: Date.now(),
    };
    listeners.forEach((listener) => listener());
  });
  expect(host.querySelector("table")).not.toBeNull();
  expect(host.querySelector(".admin-split-panel")).toBeNull();
});

it("takes one motion to leave a page with a panel open", async () => {
  await open(`/observability/status?entry=${encodeURIComponent(entry)}`);
  const pictures: (() => void)[] = [];
  document.startViewTransition = ((apply: () => void) => {
    pictures.push(apply);
    return { ready: Promise.resolve(), finished: Promise.resolve() };
  }) as unknown as Document["startViewTransition"];
  try {
    await go("/observability/alerts");
    expect(pictures).toHaveLength(1);
    expect(heading()).toBe("Status");
    await act(async () => pictures[0]!());
    expect(heading()).toBe("Alerts");
  } finally {
    Reflect.deleteProperty(document, "startViewTransition");
  }
});

it("opens project pickup from Overview and drops its private rows when covered", async () => {
  await loadView("overview");
  await open("/");
  expect(host.querySelector('a[href="/projects"]')).not.toBeNull();
  await go("/projects");
  expect(heading()).toBe("Projects");
  const row = host.querySelector<HTMLButtonElement>(
    'tr[data-record-id="field-notes"] button',
  )!;
  expect(row.getAttribute("aria-expanded")).toBe("false");
  await act(async () => row.click());
  expect(row.getAttribute("aria-expanded")).toBe("true");
  expect(
    host
      .querySelector(
        'a[href="https://github.com/example/field-notes/issues/42"]',
      )
      ?.getAttribute("rel"),
  ).toContain("noreferrer");
  try {
    await act(async () => setHidePrivate(true));
    expect(host.textContent).not.toContain("Field notes");
    expect(host.querySelector("tr[data-record-id]")).toBeNull();
    expect(host.querySelector('a[href*="github.com/example"]')).toBeNull();
  } finally {
    await act(async () => setHidePrivate(false));
  }
});

it("filters projects by agent mode without opening a decision or changing the route", async () => {
  await loadView("overview");
  await open("/projects");
  const tab = (value: string) =>
    host.querySelector<HTMLButtonElement>(
      `[role="radiogroup"][aria-label="Agent mode"] [data-value="${value}"]`,
    )!;
  const ids = () =>
    [...host.querySelectorAll("tr[data-record-id]")].map((row) =>
      row.getAttribute("data-record-id"),
    );
  expect(tab("all").textContent).toContain("(5)");
  expect(tab("autonomous").textContent).toContain("(2)");
  expect(tab("unreviewed")).toBeNull();
  await act(async () => tab("autonomous").click());
  expect(ids()).toEqual(["field-notes", "system"]);
  expect(host.querySelector(".admin-table-expanded")).toBeNull();
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        '[data-record-id="field-notes"] button',
      )!
      .click(),
  );
  expect(host.querySelector(".admin-table-expanded")).not.toBeNull();
  await act(async () => tab("coach").click());
  expect(ids()).toEqual(["geometry"]);
  expect(host.querySelector(".admin-table-expanded")).toBeNull();
  await act(async () => tab("all").click());
  expect(ids()).toHaveLength(5);
  expect(window.location.pathname).toBe("/projects");
});
