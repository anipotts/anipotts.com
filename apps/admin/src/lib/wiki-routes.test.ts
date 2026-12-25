import { describe, expect, it } from "vitest";
import { dataRoute, type KnowledgeRoute } from "./data-routes";
import { wikiCategoryHref, wikiPlace, wikiSpecialHref } from "./wiki-routes";

const place = (path: string) =>
  wikiPlace(
    dataRoute(new URL(path, "https://admin.invalid")) as KnowledgeRoute,
  );

describe("wiki addresses", () => {
  it("tells articles, record pages and special pages apart", () => {
    expect(place("/wiki")).toEqual({ page: "main" });
    expect(place("/wiki/garden-planner")).toEqual({
      page: "article",
      slug: "garden-planner",
    });
    expect(place("/wiki/ent-robin")).toEqual({ page: "record" });
    expect(place("/wiki?kind=place")).toEqual({
      page: "portal",
      kind: "place",
    });
    expect(place(wikiSpecialHref("map"))).toEqual({ page: "map" });
    expect(place(wikiCategoryHref("Placeholder Bay"))).toEqual({
      page: "category",
      id: "placeholder-bay",
    });
    for (const path of ["special:nope", "portal:nope", "Upper", "x:y"])
      expect(place(`/wiki/${path}`)).toEqual({ page: "unknown" });
  });
});
