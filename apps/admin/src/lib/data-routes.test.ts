import { describe, expect, it } from "vitest";
import {
  READER_KINDS,
  dataKind,
  dataRecordHref,
  dataRecordsHref,
  dataRoute,
  dataSource,
  dataSourcesHref,
  knowledgeEntityHref,
  knowledgeHref,
  knowledgeRedirect,
  lifeRedirect,
} from "./data-routes";
import { dataReadPath } from "../data/personal-context";

const url = (path: string) => new URL(path, "https://admin.invalid");
const id = "rec-0123456789abcdef0123456789abcdef";

describe("Data routes", () => {
  it("keeps only the supported kind filter", () => {
    expect(dataKind("contact")).toBe("contact");
    expect(dataKind("note")).toBe("note");
    // The retired Life taxonomy is no filter.
    for (const retired of ["people", "projects", "places", "events", "notes"])
      expect(dataKind(retired)).toBe("all");
    expect(dataKind("__proto__")).toBe("all");
    expect(dataKind(null)).toBe("all");
    expect(dataRecordsHref("browsing_day")).toBe(
      "/data/records?kind=browsing_day",
    );
    expect(dataRecordsHref()).toBe("/data/records");
  });

  it("filters by every kind the store holds, by System's own names (A-30)", () => {
    expect(READER_KINDS).toEqual([
      "browsing_day",
      "work_day",
      "message",
      "contact",
      "note",
      "voice_memo",
      "document",
      "person",
      "assertion",
      "connection",
      "relationship_profile",
      "life_event",
      "moment",
      "moment_candidate",
      "idea",
      "food_order",
      "health_day",
      "group_membership",
      "handle_classification",
      "legacy_assertion",
      "legacy_event",
    ]);
    for (const kind of READER_KINDS)
      expect(dataReadPath({ method: "search", q: "", kind })).toContain(
        `kind=${kind}`,
      );
  });

  it("keeps a source filter only in the reader's id shape", () => {
    expect(dataSource("synthetic-contacts")).toBe("synthetic-contacts");
    expect(dataSource("apple.voice_memos")).toBe("apple.voice_memos");
    expect(dataSource("apple:voice-memos")).toBe("apple:voice-memos");
    expect(dataSource("a/b")).toBeNull();
    expect(dataSource("x".repeat(121))).toBeNull();
    expect(dataRecordsHref({ kind: "contact", source: "claude" })).toBe(
      "/data/records?kind=contact&source=claude",
    );
  });

  it("names a record by its reader id and keeps the filters", () => {
    expect(dataRecordHref(id)).toBe(`/data/records/${id}`);
    expect(dataRecordHref(id, "work_day")).toBe(
      `/data/records/${id}?kind=work_day`,
    );
    expect(dataRecordHref(id, { source: "claude" })).toBe(
      `/data/records/${id}?source=claude`,
    );
  });

  it("links the life wiki by kind and entity", () => {
    expect(knowledgeHref()).toBe("/wiki");
    expect(knowledgeHref("topic")).toBe("/wiki?kind=topic");
    expect(knowledgeEntityHref("ent-robin")).toBe("/wiki/ent-robin");
    expect(knowledgeEntityHref("ent-robin", "person")).toBe(
      "/wiki/ent-robin?kind=person",
    );
  });

  it("reads the four sibling views and nothing else", () => {
    expect(dataRoute(url("/data/records?kind=message&source=claude"))).toEqual({
      view: "records",
      id: null,
      kind: "message",
      source: "claude",
    });
    expect(dataRoute(url(`/data/records/${id}/`))).toEqual({
      view: "records",
      id,
      kind: "all",
      source: null,
    });
    expect(dataRoute(url("/data/sources?view=health"))).toEqual({
      view: "sources",
      id: null,
    });
    expect(dataRoute(url(dataSourcesHref("ani-browsing")))).toEqual({
      view: "sources",
      id: "ani-browsing",
    });
    expect(dataRoute(url("/data/sources?source=a/b"))).toEqual({
      view: "sources",
      id: null,
    });
    expect(dataRoute(url("/data/health"))).toEqual({
      view: "health",
      day: null,
    });
    expect(dataRoute(url("/data/health?day=2001-01-01&q=private"))).toEqual({
      view: "health",
      day: "2001-01-01",
    });
    expect(dataRoute(url("/data/health?day=anything"))).toEqual({
      view: "health",
      day: null,
    });
    expect(dataRoute(url("/data/knowledge/ent-robin?kind=person"))).toEqual(
      dataRoute(url("/wiki/ent-robin?kind=person")),
    );
    expect(dataRoute(url("/wiki"))).toEqual({
      view: "knowledge",
      id: null,
      kind: null,
    });
    expect(dataRoute(url("/wiki?kind=place&q=x"))).toEqual({
      view: "knowledge",
      id: null,
      kind: "place",
    });
    expect(dataRoute(url("/wiki?kind=decision"))).toEqual({
      view: "knowledge",
      id: null,
      kind: null,
    });
    expect(dataRoute(url("/wiki/ent-robin?kind=person"))).toEqual({
      view: "knowledge",
      id: "ent-robin",
      kind: "person",
    });
    for (const path of [
      "/data",
      "/data/records/not-an-id",
      "/data/records/%E0%A4%A",
      `/data/records/${id}/history`,
      "/data/unknown",
      "/wiki/a%2Fb",
      "/wiki/-lead",
      `/wiki/${"x".repeat(129)}`,
      "/wiki/ent-robin/history",
    ])
      expect(dataRoute(url(path)), path).toBeNull();
  });

  it.each([
    [undefined, "/data/records"],
    ["overview", "/data/records"],
    ["people", "/data/records?kind=contact"],
    ["projects", "/data/records"],
    ["places", "/data/records"],
    ["timeline", "/data/records"],
    ["preview", "/data/records"],
    ["sources", "/data/sources"],
    ["health", "/data/health"],
    ["aesthetics", "/data/records"],
    ["anything-else", "/data/records"],
  ])("lands /life/%s on %s", (section, destination) => {
    expect(lifeRedirect(section)).toBe(destination);
  });

  it.each([
    [null, "/wiki"],
    ["all", "/wiki"],
    ["people", "/wiki?kind=person"],
    ["person", "/wiki?kind=person"],
    ["project", "/wiki?kind=project"],
    ["place", "/wiki?kind=place"],
    ["locations", "/wiki?kind=place"],
    ["topic", "/wiki?kind=topic"],
    ["decision", "/wiki"],
    ["system", "/wiki"],
    ["__proto__", "/wiki"],
  ])("lands /knowledge?kind=%s on %s", (kind, destination) => {
    expect(knowledgeRedirect(kind)).toBe(destination);
  });
});
