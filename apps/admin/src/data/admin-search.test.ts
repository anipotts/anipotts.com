import { describe, expect, it } from "vitest";
import { searchAdminResults, type AdminSearchResult } from "./admin-search";

const row = (
  label: string,
  more: Partial<AdminSearchResult> = {},
): AdminSearchResult => ({
  id: `${more.domain ?? "content"}:${label}`,
  label,
  domain: "content",
  kind: "pages",
  currentFact: "",
  source: "admin",
  freshness: "current",
  href: "/",
  keywords: [],
  ...more,
});
const labels = (rows: AdminSearchResult[], query: string) =>
  searchAdminResults(rows, query).map(({ label }) => label);

describe("admin search", () => {
  it("puts the name that was typed before names and text that contain it", () => {
    const rows = [
      row("Notes on a garden", { currentFact: "garden" }),
      row("Bike", { currentFact: "kept beside the garden" }),
      row("Garden planner"),
      row("Garden"),
    ];
    expect(labels(rows, "garden")).toEqual([
      "Garden",
      "Garden planner",
      "Notes on a garden",
      "Bike",
    ]);
  });
  it("puts a page before what is on it when both match as well", () => {
    const rows = [
      row("Status"),
      row("Status", { domain: "navigation", kind: "destination" }),
    ];
    expect(searchAdminResults(rows, "stat")[0]).toBe(rows[1]);
  });
  it("forgives a typo in a name, after every exact match", () => {
    const rows = [row("Records"), row("Recital")];
    expect(labels(rows, "recrods")).toEqual(["Records"]);
    expect(labels(rows, "rec")).toEqual(["Records", "Recital"]);
  });
  it("does not look for typos in a summary", () => {
    const rows = [
      row("home", { keywords: ["a site that records what is being built"] }),
    ];
    expect(labels(rows, "records")).toEqual(["home"]);
    expect(labels(rows, "recrods")).toEqual([]);
  });
  it("matches words across a row's name, kind, facts and other names", () => {
    const rows = [
      row("claudemon", { kind: "projects", keywords: ["cost tracker"] }),
    ];
    expect(labels(rows, "projects claude")).toEqual(["claudemon"]);
    expect(labels(rows, "cost tracker")).toEqual(["claudemon"]);
    expect(labels(rows, "transcript recipient")).toEqual([]);
  });
  it("never matches a row by the group it is in", () => {
    expect(labels([row("Garden")], "admin")).toEqual([]);
    expect(labels([row("Garden")], "content")).toEqual([]);
  });
  it("finds a record by its app", () => {
    const rows = [row("Casey", { domain: "data", source: "Messages" })];
    expect(labels(rows, "casey messages")).toEqual(["Casey"]);
  });
  it("answers with nothing for punctuation alone", () => {
    expect(labels([row("Garden")], "??")).toEqual([]);
  });
});
