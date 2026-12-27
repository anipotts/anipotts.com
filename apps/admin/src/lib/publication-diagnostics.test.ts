import { describe, expect, it } from "vitest";
import {
  publicationIssues,
  publicationIssueMessage,
  publicationProblem,
} from "./publication-diagnostics";

describe("bounded publication diagnostics", () => {
  const issue = {
    record: { kind: "writing" as const, id: "synthetic" },
    field: "project",
    code: "unknown_project_reference",
  };
  it("accepts only safe identities, paths and known codes without authored values", () => {
    expect(
      publicationIssues([
        { ...issue, source: "private source", message: "raw provider error" },
        { ...issue, field: "https://private.invalid/?secret" },
        { ...issue, code: "private source" },
        { ...issue, record: { kind: "writing" as const, id: "../../private" } },
      ]),
    ).toEqual([issue]);
    expect(
      publicationIssues(Array.from({ length: 1000 }, () => issue)),
    ).toHaveLength(20);
    expect(publicationIssues(null)).toEqual([]);
  });
  it("says what to do, and never shows a code it does not know", () => {
    expect(publicationIssueMessage(issue)).toContain("Choose another");
    expect(publicationProblem("unsupported_slug_change")).toMatchObject({
      retry: false,
    });
    expect(publicationProblem("reader_not_ready").retry).toBe(true);
    const unknown = publicationProblem("raw provider error");
    expect(unknown).toEqual({
      message: "The website didn’t answer.",
      retry: true,
    });
  });
});
