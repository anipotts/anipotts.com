import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/wiki_v1.synthetic.json";
import { PrivateReaderError, readerFetch } from "./private-reader-fetch";
import {
  WikiContractError,
  createFixtureWikiReader,
  createPrivateWikiReader,
  parseWikiIndex,
  parseWikiPage,
  wikiPagePath,
  wikiSearchPath,
} from "./private-reader-wiki";

const envelope = (data: unknown) => ({
  schema: "personal_context_data_v1",
  response_observed_at: "2026-12-25T12:00:00Z",
  data,
});
const page = () => structuredClone(fixture.pages["robin-example"]);
const session = {
  bearer: () => "synthetic",
  renew: vi.fn(),
  deny: vi.fn(),
  getState: () => ({ status: "ready" }),
} as unknown as Parameters<typeof createPrivateWikiReader>[0];
const answering = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => Response.json(body, { status }));

describe("the encyclopedia contract", () => {
  it("reads every sample article and the index", async () => {
    const reader = createFixtureWikiReader(fixture);
    const index = await reader.index();
    for (const { slug } of index.articles)
      expect((await reader.page(slug))?.slug).toBe(slug);
    expect(await reader.page("seed-library")).toBeNull();
  });

  it("reads newer replies and drops the fields it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const newer = { ...page(), html: "<b>private</b>" };
    expect(parseWikiPage(envelope(newer))).toEqual(
      parseWikiPage(envelope(page())),
    );
    const index = structuredClone(fixture.index);
    expect(
      parseWikiIndex(
        envelope({
          ...index,
          articles: index.articles.map((item) => ({ ...item, html: "<b>" })),
        }),
      ),
    ).toEqual(parseWikiIndex(envelope(index)));
    expect(warn.mock.calls).toEqual([
      ["Ignored unknown field in wiki reply: html"],
    ]);
    warn.mockRestore();
  });

  it("says what changed without the commit prefix", () => {
    const index = structuredClone(fixture.index);
    index.recent[0]!.summary = "docs(wiki): add the snake_case page";
    index.recent[1]!.summary = "Moved to: the harbor";
    const { recent } = parseWikiIndex(envelope(index));
    expect(recent[0]!.summary).toBe("Add the snake_case page");
    expect(recent[1]!.summary).toBe("Moved to: the harbor");
  });

  it("refuses a missing field, another schema, or an unknown tier or article", () => {
    const { body: _body, ...bodiless } = page();
    expect(() => parseWikiPage(envelope(bodiless))).toThrow(WikiContractError);
    expect(() =>
      parseWikiPage({ ...envelope(page()), schema: "wiki_v2" }),
    ).toThrow(WikiContractError);
    expect(() =>
      parseWikiPage(envelope({ ...page(), tier: "closed" })),
    ).toThrow(WikiContractError);
    expect(() => parseWikiPage(envelope(page()), "pottery")).toThrow(
      WikiContractError,
    );
    const index = structuredClone(fixture.index);
    index.events[0]!.slug = "nobody";
    expect(() => parseWikiIndex(envelope(index))).toThrow(WikiContractError);
  });

  it("asks only for the wiki's own routes and maps a missing article to null", async () => {
    const fetcher = answering(200, envelope(page()));
    const reader = createPrivateWikiReader(session, { fetch: fetcher });
    await reader.page("robin-example");
    expect(new URL(String(fetcher.mock.calls[0]![0])).pathname).toBe(
      "/v1/data/wiki/pages/robin-example",
    );
    const missing = createPrivateWikiReader(session, {
      fetch: answering(404, {}),
    });
    expect(await missing.page("robin-example")).toBeNull();
    await expect(missing.index()).rejects.toBeInstanceOf(PrivateReaderError);
  });

  it("never sends an address or a query outside the contract", async () => {
    expect(() => wikiPagePath("../records")).toThrow();
    expect(() => wikiPagePath("ent-robin")).toThrow();
    expect(() => wikiSearchPath("  ")).toThrow();
    expect(() => wikiSearchPath("x".repeat(201))).toThrow();
    const fetcher = answering(200, {});
    for (const path of [
      "/v1/data/wiki?q=x",
      "/v1/data/wiki/search",
      "/v1/data/wiki/pages/A",
    ])
      await expect(
        readerFetch(session, path, { fetch: fetcher }),
      ).rejects.toBeInstanceOf(PrivateReaderError);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
