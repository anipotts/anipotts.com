// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DataResult } from "../../data/personal-context";
import type { DataReader } from "../../lib/data-read-session";
import { handSearch } from "../../lib/search-handoff";
import { setHidePrivate } from "../../lib/hide-private";
import { coverRecord, parseRecord } from "./data-model";
import { RecordPanel } from "./RecordPanel";
import { RecordsExplorer } from "./RecordsView";

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function ready(
  items: unknown[],
  next_offset: number | null,
  source?: string,
): DataResult {
  return {
    state: "ready",
    scope: "owner",
    observedAt: "2026-11-19",
    data: { items, next_offset, total: 7, ...(source ? { source } : {}) },
  };
}

const legacyFilter = {
  state: "invalid",
  message: "The source rejected this read request.",
  unsupported: "source-filter",
} as const;

function record(id: number, source_id = "contacts") {
  return {
    record_id: `rec-${id.toString(16).padStart(32, "0")}`,
    kind: "person",
    title: `Fixture person ${id}`,
    source_id,
    status: "current",
    tier: "open",
  };
}

async function show(reader: DataReader, source: string | null = "contacts") {
  await act(async () =>
    root.render(
      <RecordsExplorer
        route={{ view: "records", kind: "all", id: null, source }}
        reader={reader}
        navigate={vi.fn()}
        split={false}
      />,
    ),
  );
}
function action(label: string) {
  return [...host.querySelectorAll("button")].find(
    (button) =>
      button.textContent?.trim() === label ||
      button.getAttribute("aria-label") === label,
  );
}

it("makes the first source match after the scan budget reachable", async () => {
  const offsets: number[] = [];
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    if (request.source !== undefined) return legacyFilter;
    const offset = request.offset ?? 0;
    offsets.push(offset);
    return offset < 5
      ? ready([record(offset, "other")], offset + 1)
      : ready([record(6)], null);
  };
  await show(reader);
  expect(offsets).toEqual([0, 1, 2, 3, 4]);
  expect(host.textContent).toContain("More records to search");
  expect(host.textContent).not.toContain("No matching records");
  await act(async () => action("Load more")!.click());
  expect(offsets).toEqual([0, 1, 2, 3, 4, 5]);
  expect(host.textContent).toContain("Fixture person 6");
  expect(action("Load more")).toBeUndefined();
});

it("offers the sources of loaded records when the catalog times out", async () => {
  const reader: DataReader = async (request) =>
    request.method === "search"
      ? ready([record(1, "synthetic-notes")], null)
      : { state: "unavailable", message: "" };
  await show(reader, null);
  const source = action("Source: Loaded records");
  expect(source).toBeDefined();
  await act(async () => source!.click());
  const allSources = [
    ...document.querySelectorAll('[role="menuitemradio"]'),
  ].find((item) => item.textContent === "All sources");
  expect(
    allSources
      ?.closest('[role="menu"]')
      ?.querySelectorAll('[role="menuitemradio"]'),
  ).toHaveLength(2);
});

it("retries the failed continuation and keeps matching rows already read", async () => {
  const offsets: number[] = [];
  let interrupted = true;
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    if (request.source !== undefined) return legacyFilter;
    const offset = request.offset ?? 0;
    offsets.push(offset);
    if (offset === 0) return ready([record(0)], 1);
    if (interrupted) {
      interrupted = false;
      return { state: "unavailable", message: "" };
    }
    return ready([record(0), record(1)], null);
  };
  await show(reader);
  expect(host.textContent).toContain("Fixture person 0");
  expect(host.textContent).toContain("More records unreadable");
  await act(async () => action("Retry more records")!.click());
  expect(offsets).toEqual([0, 1, 1]);
  expect(
    host.querySelectorAll(`[data-record-id="${record(0).record_id}"]`),
  ).toHaveLength(1);
  expect(host.textContent).toContain("Fixture person 1");
});

it("groups dated and undated records, and covers every one on request", async () => {
  const reader: DataReader = async (request) =>
    request.method === "search"
      ? ready(
          [
            {
              ...record(1),
              occurred_at: "2026-11-19",
              date_precision: "day",
              search_excerpt: "Search match",
            },
            {
              ...record(2),
              tier: "intimate",
              search_excerpt: "Private match text",
            },
          ],
          null,
          "contacts",
        )
      : ready([], null);
  await show(reader);
  expect(
    host.querySelector('[data-group-row] time[datetime="2026-11-19"]'),
  ).not.toBeNull();
  expect(host.textContent).toContain("No occurrence date");
  expect(host.textContent).toContain("Search match");
  expect(host.textContent).toContain("Private match text");
  await act(async () => setHidePrivate(true));
  expect(host.textContent).toContain("Private person, hidden");
  expect(host.textContent).not.toContain("Private match text");
  expect(host.innerHTML).not.toContain("Fixture person");
  expect(host.innerHTML).not.toContain("Search match");
  // The layout stays: both rows, their day and their source.
  expect(host.querySelectorAll("[data-record-id]")).toHaveLength(2);
  expect(
    host.querySelector('[data-group-row] time[datetime="2026-11-19"]'),
  ).not.toBeNull();
  await act(async () => setHidePrivate(false));
  expect(host.textContent).toContain("Private match text");
});

it("discards an old continuation when the source changes", async () => {
  let resolveOld: (result: DataResult) => void = () => {};
  let searchCount = 0;
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    searchCount++;
    if (searchCount === 1)
      return new Promise((resolve) => {
        resolveOld = resolve;
      });
    return ready([record(2, "different")], null, "different");
  };
  await show(reader);
  await show(reader, "different");
  await act(async () => resolveOld(ready([record(1)], 1, "contacts")));
  expect(searchCount).toBe(2);
  expect(host.textContent).toContain("Fixture person 2");
  expect(host.textContent).not.toContain("Fixture person 1");
});

it("uses the server's exact source and offset with a compatible reader", async () => {
  const requests: Array<{ source?: string; offset?: number }> = [];
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    requests.push({ source: request.source, offset: request.offset });
    return request.offset === 0
      ? ready([record(1)], 1, "contacts")
      : ready([record(2)], null, "contacts");
  };
  await show(reader);
  expect(requests).toEqual([{ source: "contacts", offset: 0 }]);
  await act(async () => action("Load more")!.click());
  expect(requests).toEqual([
    { source: "contacts", offset: 0 },
    { source: "contacts", offset: 1 },
  ]);
  expect(host.textContent).toContain("Fixture person 2");
});

it("covers an open record while Hide private is on", async () => {
  const item = parseRecord({
    ...record(2),
    tier: "intimate",
    body: "Private body text",
  });
  await act(async () =>
    root.render(
      <RecordPanel
        record={item}
        busy={false}
        failure={null}
        onMore={vi.fn()}
        onClose={() => {}}
      />,
    ),
  );
  expect(host.textContent).toContain("Private body text");
  await act(async () => setHidePrivate(true));
  expect(host.textContent).toContain("Private person, hidden");
  expect(host.innerHTML).not.toContain("Private body text");
  expect(host.innerHTML).not.toContain("Fixture person 2");
  await act(async () => setHidePrivate(false));
  expect(host.textContent).toContain("Private body text");
});

it("leaves nothing of a record but its kind, source and time once covered", () => {
  for (const tier of ["open", "restricted", "intimate", "sealed", null]) {
    const covered = coverRecord(
      parseRecord({
        ...record(1),
        tier,
        body: "Synthetic body",
        search_excerpt: "Synthetic excerpt",
        metadata: { note: "Synthetic note" },
        provenance: { source_uri: "synthetic://place" },
      })!,
    );
    expect(covered.title).toBe("Private person, hidden");
    expect(JSON.stringify(covered)).not.toMatch(/synthetic|Fixture person/i);
  }
});

it("keeps the open record, marked busy, until the next one is read", async () => {
  const waiting: ((result: DataResult) => void)[] = [];
  const reader: DataReader = (request) =>
    request.method === "get"
      ? new Promise((resolve) => waiting.push(resolve))
      : Promise.resolve(ready([], null));
  const open = (id: number) =>
    act(async () =>
      root.render(
        <RecordsExplorer
          reader={reader}
          route={{
            view: "records",
            id: record(id).record_id,
            kind: "all",
            source: null,
          }}
          navigate={vi.fn()}
          split={false}
        />,
      ),
    );
  const answer = (result: DataResult) =>
    act(async () => waiting.shift()!(result));
  const got = (id: number): DataResult => ({
    state: "ready",
    scope: "owner",
    observedAt: "2026-11-19",
    data: record(id),
  });
  const panel = () => host.querySelector(".data-record")!;
  await open(1);
  await answer(got(1));
  expect(panel().textContent).toContain("Fixture person 1");
  expect(panel().hasAttribute("aria-busy")).toBe(false);
  await open(2);
  expect(panel().textContent).toContain("Fixture person 1");
  expect(panel().getAttribute("aria-busy")).toBe("true");
  await answer(got(2));
  expect(panel().textContent).toContain("Fixture person 2");
  expect(panel().hasAttribute("aria-busy")).toBe(false);
  // A failed read never leaves the last record under the new address.
  await open(3);
  await answer({ state: "unavailable", message: "" });
  expect(panel().textContent).not.toContain("Fixture person 2");
});

it("gives a record known only by its day no time of day", async () => {
  const at = "2026-09-21T00:00:00Z";
  await show(async () =>
    ready(
      [
        { ...record(1), occurred_at: at, date_precision: "day" },
        { ...record(2), occurred_at: at, date_precision: "second" },
      ],
      null,
      "contacts",
    ),
  );
  const times = [...host.querySelectorAll("time.workspace-time")];
  expect(times.map((time) => time.textContent)).toEqual(["8:00 PM"]);
});

it("keeps a record's warning beside its title, whatever the source filter", async () => {
  const items = [{ ...record(1), status: "superseded" }];
  for (const source of ["contacts", null]) {
    await show(async () => ready(items, null, source ?? undefined), source);
    expect(host.querySelector("tbody [data-row-link]")!.textContent).toContain(
      "Superseded",
    );
  }
});

it("opens on the words global search handed over, in one read, and takes more while open", async () => {
  const asked: unknown[] = [];
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    asked.push(request.q);
    return ready([record(1)], null);
  };
  const where = location.href;
  handSearch("records", "garden");
  await show(reader, null);
  expect(asked).toEqual(["garden"]);
  expect(host.querySelector("input")!.value).toBe("garden");
  await act(async () => handSearch("records", "pottery"));
  expect(asked).toEqual(["garden", "pottery"]);
  expect(host.querySelector("input")!.value).toBe("pottery");
  expect(location.href).toBe(where);
});

it("drops handed over words while private content is hidden", async () => {
  const asked: unknown[] = [];
  const reader: DataReader = async (request) => {
    if (request.method === "search") asked.push(request.q);
    return ready([], null);
  };
  act(() => setHidePrivate(true));
  handSearch("records", "garden");
  await show(reader, null);
  await act(async () => handSearch("records", "pottery"));
  expect(asked).toEqual([""]);
  expect(host.innerHTML).not.toMatch(/garden|pottery/);
  await act(async () => setHidePrivate(false));
});

/** A conversation as the reader lists it; all of it synthetic. */
function chat(n: number, extra: object = {}) {
  return {
    id: `chat-${n}`,
    name: `Fixture friend ${n}`,
    handle: "+12125550100",
    group: false,
    messages: 40 + n,
    last_at: `2026-09-20T10:0${n}:00Z`,
    latest: {
      record_id: record(n).record_id,
      kind: "message",
      body: `Synthetic words ${n}`,
      occurred_at: `2026-09-20T10:0${n}:00Z`,
      tier: "intimate",
      direction: "sent",
      attachments: 0,
    },
    ...extra,
  };
}

async function showByPerson(reader: DataReader) {
  await act(async () =>
    root.render(
      <RecordsExplorer
        route={{ view: "records", kind: "message", id: null, source: null }}
        reader={reader}
        navigate={vi.fn()}
        split={false}
      />,
    ),
  );
  await act(async () => action("By person")!.click());
}
/** Each row's name, without the count that follows it. */
const rowNames = () =>
  [...host.querySelectorAll("[data-row-link]")].map(
    (row) =>
      /^(Fixture friend \d|Texts to yourself)/.exec(
        row.textContent!.trim(),
      )?.[0],
  );

it("lists every conversation by person, texts to yourself last", async () => {
  const offsets: unknown[] = [];
  const reader: DataReader = async (request) => {
    if (request.method !== "conversations") return ready([], null);
    offsets.push(request.offset);
    const first = request.offset === 0;
    const page = first
      ? ready([chat(1, { self: true }), chat(2)], 2)
      : ready([chat(2), chat(3)], null);
    if (page.state === "ready") page.data.unplaced = 5;
    return page;
  };
  await showByPerson(reader);
  expect(rowNames()).toEqual(["Fixture friend 2", "Texts to yourself"]);
  expect(host.textContent).toContain(", 42 messages");
  expect(host.textContent).toContain("You: Synthetic words 2");
  expect(host.textContent).not.toContain("no conversation saved");
  await act(async () => action("Load more")!.click());
  expect(offsets).toEqual([0, 2]);
  expect(rowNames()).toEqual([
    "Fixture friend 2",
    "Fixture friend 3",
    "Texts to yourself",
  ]);
  expect(host.textContent).toContain("5 messages have no conversation");
  expect(document.activeElement?.textContent).toContain("Fixture friend 3");
});

it("says where the messages are when none has a conversation", async () => {
  await showByPerson(async () => {
    const page = ready([], null);
    if (page.state === "ready") page.data.unplaced = 1;
    return page;
  });
  expect(host.textContent).toContain("No conversations");
  expect(host.textContent).toContain(
    "1 message has no conversation saved. By day lists every message.",
  );
});

it("folds loaded messages by person when an older reader lists none", async () => {
  const asked: string[] = [];
  const reader: DataReader = async (request) => {
    asked.push(request.method);
    if (request.method === "conversations")
      return { state: "invalid", message: "", unsupported: "conversations" };
    if (request.method !== "search" || request.limit !== 200)
      return ready([], null);
    const { latest, messages: _messages, ...conversation } = chat(1);
    return ready(
      [1, 2].map((n) => ({
        ...latest,
        ...record(n, "messages"),
        kind: "message",
        conversation,
      })),
      null,
    );
  };
  await showByPerson(reader);
  expect(rowNames()).toEqual(["Fixture friend 1"]);
  expect(host.textContent).toContain(", 2 messages");
  await act(async () => action("By day")!.click());
  await act(async () => action("By person")!.click());
  expect(asked.filter((method) => method === "conversations")).toHaveLength(1);
});

it("retries a conversation list that did not load", async () => {
  let down = true;
  const reader: DataReader = async (request) => {
    if (request.method !== "conversations") return ready([], null);
    return down
      ? { state: "unavailable", message: "" }
      : ready([chat(1)], null);
  };
  await showByPerson(reader);
  expect(rowNames()).not.toContain("Fixture friend 1");
  down = false;
  await act(async () => action("Try again")!.click());
  expect(rowNames()).toEqual(["Fixture friend 1"]);
});

it("reads on by itself when a page folds into a row, up to four pages", async () => {
  const offsets: number[] = [];
  const reader: DataReader = async (request) => {
    if (request.method !== "search") return ready([], null);
    const offset = request.offset ?? 0;
    offsets.push(offset);
    const { latest, messages: _messages, ...conversation } = chat(1);
    return ready(
      [1, 2].map((n) => ({
        ...latest,
        ...record(offset + n, "messages"),
        kind: "message",
        conversation,
      })),
      offset + 60,
    );
  };
  await show(reader, null);
  expect(offsets).toEqual([0, 60, 120, 180]);
  expect(rowNames()).toEqual(["Fixture friend 1"]);
  expect(host.textContent).toContain(", 8 messages");
  await act(async () => action("Load more")!.click());
  expect(offsets).toEqual([0, 60, 120, 180, 240]);
});
