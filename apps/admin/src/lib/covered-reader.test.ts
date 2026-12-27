import { expect, it, vi } from "vitest";
import {
  PRIVATE_READER_ORIGIN,
  createPrivateDataReader,
  type BearerSource,
} from "./private-reader-fetch";
import { readPanel } from "./private-reader-panel";

const id = `rec-${"a".repeat(32)}`;
const session = (scope: string[]): BearerSource =>
  ({
    bearer: () => "synthetic",
    renew: async () => ({ status: "cleared", reason: "denied" }),
    deny: () => undefined,
    getState: () => ({
      status: "ready",
      credential: { scope, expiresAt: Date.now() / 1000 + 60 },
    }),
  }) as unknown as BearerSource;
const envelope = (data: unknown) =>
  Response.json({
    schema: "personal_context_data_v1",
    response_observed_at: "2026-12-26T00:00:00Z",
    data,
  });
const reply = (data: unknown) =>
  vi.fn<typeof fetch>(async () => envelope(data));
const asked = (fetch: ReturnType<typeof reply>) =>
  fetch.mock.calls.map(([url]) =>
    String(url).slice(PRIVATE_READER_ORIGIN.length),
  );
const record = { covered: true, record_id: id, kind: "note", source_id: "s" };

it("asks for covered records and never sends the words searched for", async () => {
  const fetch = reply({ items: [record], total: 1, next_offset: null });
  const read = createPrivateDataReader(session(["data:read"]), {
    fetch,
    covered: true,
  });
  const result = await read({ method: "search", q: "zanzibar", limit: 30 });
  expect(result).toMatchObject({ state: "ready", data: { items: [record] } });
  expect(asked(fetch)).toEqual([
    "/v1/data/search?q=&limit=30&offset=0&covered=1",
  ]);
});

it("opens a covered record, and drops any words a reply still carried", async () => {
  const fetch = reply({
    ...record,
    title: "zanzibar",
    metadata: { a: "zanzibar" },
  });
  const read = createPrivateDataReader(session(["data:read"]), {
    fetch,
    covered: true,
  });
  const result = await read({ method: "get", id });
  expect(result).toMatchObject({
    state: "ready",
    data: { ...record, body: "" },
  });
  expect(JSON.stringify(result)).not.toContain("zanzibar");
  expect(asked(fetch)[0]).toContain("&covered=1");
});

it("reads no conversation while covered", async () => {
  const fetch = reply({});
  const read = createPrivateDataReader(session(["data:read"]), {
    fetch,
    covered: true,
  });
  expect((await read({ method: "conversation", id })).state).toBe("invalid");
  expect(fetch).not.toHaveBeenCalled();
});

it("lists covered conversations with no one named, whatever a reply carried", async () => {
  const fetch = reply({
    items: [
      {
        id: "zanzibar",
        name: "zanzibar",
        messages: 12,
        latest: { ...record, body: "zanzibar" },
      },
    ],
    total: 1,
    next_offset: null,
    unplaced: 3,
  });
  const read = createPrivateDataReader(session(["data:read"]), {
    fetch,
    covered: true,
  });
  const result = await read({ method: "conversations", limit: 60 });
  expect(result).toMatchObject({
    state: "ready",
    data: {
      items: [{ covered: true, latest: record }],
      total: 1,
      next_offset: null,
    },
  });
  expect(JSON.stringify(result)).not.toMatch(/zanzibar|messages|unplaced/);
  expect(asked(fetch)).toEqual([
    "/v1/data/conversations?limit=60&offset=0&covered=1",
  ]);
});

it("says so when an older reader lists no conversations", async () => {
  for (const status of [400, 404]) {
    const read = createPrivateDataReader(session(["data:read"]), {
      fetch: async () => Response.json({ error: "not_found" }, { status }),
    });
    expect(await read({ method: "conversations" })).toMatchObject({
      state: "invalid",
      unsupported: "conversations",
    });
  }
});

it("shows nothing uncovered when an older reader refuses", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ error: "invalid_request" }, { status: 400 }),
  );
  const read = createPrivateDataReader(session(["data:read"]), {
    fetch,
    covered: true,
  });
  expect((await read({ method: "search", q: "" })).state).toBe("invalid");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("asks for a covered panel, and flattens it", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({
      version: "panel_v1",
      service: "health",
      observed_at: "2026-12-26T00:00:00Z",
      today: "2026-12-26",
      days: 3,
      updated: { at: null, stale: false },
      metrics: [
        {
          key: "sample",
          label: "Sample",
          group: "Group",
          unit: "",
          digits: 0,
          kind: "total",
          icon: "star",
          detail: false,
          stale: false,
          latest: { date: "2026-12-26", value: 0 },
          points: [],
        },
      ],
    }),
  );
  const panel = await readPanel(session(["panel:read"]), "health", {
    fetch,
    covered: true,
  });
  expect(String(fetch.mock.calls[0]![0])).toMatch(
    /\/v1\/panels\/health\?covered=1$/,
  );
  expect([...panel.metrics[0]!.values.values()]).toEqual([1, 1, 1]);
});
