// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import wiki from "../fixtures/wiki_v1.synthetic.json";
import type { AdminSearchResult } from "../data/admin-search";
import type { DataFixture } from "./data-fixture-reader";

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
const page: AdminSearchResult = {
  id: "content:pages:home",
  label: "home",
  domain: "content",
  kind: "pages",
  currentFact: "",
  source: "",
  freshness: "current",
  href: "/content/pages/home",
  keywords: [],
};
const fixture = { wiki } as unknown as DataFixture;
let index: typeof import("./admin-search-index");
let sources: typeof import("./search-sources");
beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  index = await import("./admin-search-index");
  sources = await import("./search-sources");
});
afterEach(() => vi.restoreAllMocks());
const labels = (hidden = false) =>
  index.providedSearchEntries(hidden).map(({ label }) => label);

it("reads Content and article names once, wherever search opens", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    json({ searchEntries: [page] }),
  );
  const open = () =>
    sources.readSearchSources({ fixture, fetch: fetcher, wiki: true });
  await Promise.all([open(), open()]);
  await open();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(labels()).toEqual(expect.arrayContaining(["home", "Garden planner"]));
});
it("tries a failed read again the next time", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async () => json({ searchEntries: [page] }));
  await sources.readSearchSources({ fetch: fetcher, wiki: false });
  expect(labels()).toEqual([]);
  await sources.readSearchSources({ fetch: fetcher, wiki: false });
  expect(labels()).toEqual(["home"]);
});
it("lets a page's newer rows replace the ones search read", async () => {
  const old = { ...page, id: "content:pages:old", label: "old page" };
  const fetcher = vi.fn<typeof fetch>(async () =>
    json({ searchEntries: [page, old] }),
  );
  await sources.readSearchSources({ fetch: fetcher, wiki: false });
  expect(labels()).toEqual(["home", "old page"]);
  index.provideSearchEntries("content:overview", [
    { ...page, label: "renamed home" },
  ]);
  expect(labels()).toEqual(["renamed home"]);
});
it("finds no article or record while private content is hidden", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    json({ searchEntries: [page] }),
  );
  await sources.readSearchSources({ fixture, fetch: fetcher, wiki: true });
  index.provideSearchEntries("data", [
    { ...page, id: "data:record:1", label: "Casey", domain: "data" },
  ]);
  expect(labels(true)).toEqual(["home"]);
});
it("forgets article names when the private session ends", async () => {
  const { createPrivateReaderSession } =
    await import("./private-reader-client");
  const fetcher = vi.fn<typeof fetch>(async (input) =>
    String(input).includes("/v1/data/wiki")
      ? json({
          schema: "personal_context_data_v1",
          response_observed_at: "2026-12-27T00:00:00Z",
          data: wiki.index,
        })
      : String(input).includes("inventory")
        ? json({ searchEntries: [page] })
        : json({
            credential: "synthetic",
            scope: ["data:read"],
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          }),
  );
  const session = createPrivateReaderSession({
    fetch: fetcher,
    csrf: async () => "fixture",
  });
  await sources.readSearchSources({ session, fetch: fetcher, wiki: true });
  expect(labels()).toContain("Garden planner");
  session.logout();
  expect(labels()).toEqual(["home"]);
  // Nothing about the search left the browser.
  for (const [url] of fetcher.mock.calls)
    expect(String(url)).not.toMatch(/[?&]q=/);
});
