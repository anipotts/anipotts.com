import { expect, it } from "vitest";
import { publishedInventoryEntries } from "./editorial-published-inventory";
import type { PublishedSnapshot } from "@anipotts/content/editorial/direct-publication";
const published = (id: string, status = "published") =>
  ({
    record: { kind: "writing", id },
    source: `---\ntitle: CMS title\nsummary: CMS context\nstatus: ${status}\npublished_at: 2026-09-20\n---\nCMS body`,
    publishedAt: "2026-09-21T15:04:05.000Z",
    publicationId: `pub-${id}`,
  }) as PublishedSnapshot;
it("lists every published record with its body, time and publication id", () => {
  const result = publishedInventoryEntries([
    published("first"),
    published("second"),
  ]);
  expect(result.map((entry) => entry.id)).toEqual(["first", "second"]);
  expect(result[0]).toMatchObject({
    collection: "writing",
    data: { title: "CMS title" },
    body: "CMS body",
    publishedAt: "2026-09-21T15:04:05.000Z",
    publicationId: "pub-first",
  });
});
it("leaves the body out of small reads", () => {
  expect(
    publishedInventoryEntries([published("first")], { includeBody: false })[0],
  ).not.toHaveProperty("body");
});
it("keeps a hidden record listed with its hidden state", () => {
  expect(
    publishedInventoryEntries([published("first", "draft")])[0]!.data.status,
  ).toBe("draft");
});
it("fails closed on an invalid published record", () => {
  expect(() =>
    publishedInventoryEntries([{ ...published("bad"), source: "invalid" }]),
  ).toThrow();
});
