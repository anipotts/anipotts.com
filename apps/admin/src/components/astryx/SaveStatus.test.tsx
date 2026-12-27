import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DirectPublicationStatus } from "../../lib/editorial-publication-status";
import type { SaveState } from "../../lib/home-autosave";
import { recordStatus, SaveStatus, type SaveStatusState } from "./SaveStatus";

it.each<[SaveStatusState, string]>([
  ["unsaved", "Saving…"],
  ["saving", "Saving…"],
  ["save-failed", "Not saved"],
  ["conflict", "Pick a version"],
  ["deleted", "Deleted"],
  ["publishing", "Publishing…"],
  ["publish-failed", "Didn’t publish"],
  ["draft", "Draft"],
  ["hidden", "Off the site"],
  ["edited", "Unpublished edits"],
  ["live", "Live"],
])("says %s in words, and announces it", (state, label) => {
  const html = renderToStaticMarkup(<SaveStatus state={state} />);
  expect(html.endsWith(`>${label}</span></div>`)).toBe(true);
  expect(html).toContain('role="status"');
  expect(html).toContain('aria-live="polite"');
  // The colored dot repeats the word, so it is not read out.
  expect(html).toContain('aria-hidden="true"');
});

describe("the one thing to say about a record", () => {
  const saved = {
    source: "text",
    revision: 3,
    status: "saved",
    saveFailed: false,
  } as unknown as SaveState;
  const job = (change: Partial<DirectPublicationStatus>) =>
    ({
      phase: "validate",
      publicationId: null,
      blocked: null,
      ...change,
    }) as DirectPublicationStatus;

  it.each([
    ["never", "draft"],
    ["hidden", "hidden"],
    ["older", "edited"],
    ["current", "live"],
  ] as const)("says where saved text is: %s is %s", (site, expected) => {
    expect(recordStatus(saved, { site })).toBe(expected);
  });

  it("never calls text saved or live while some of it is not", () => {
    const site = "current" as const;
    expect(recordStatus(saved, { site, buffered: true })).toBe("unsaved");
    expect(recordStatus({ ...saved, status: "unsaved" }, { site })).toBe(
      "unsaved",
    );
    expect(recordStatus({ ...saved, status: "saving" }, { site })).toBe(
      "saving",
    );
    expect(
      recordStatus(
        { ...saved, status: "unsaved", saveFailed: true },
        { site, buffered: true },
      ),
    ).toBe("save-failed");
    expect(recordStatus({ ...saved, status: "conflict" }, { site })).toBe(
      "conflict",
    );
  });

  it("follows a publication until the website changed", () => {
    const at = (publication: DirectPublicationStatus) =>
      recordStatus(saved, { site: "never", publication });
    expect(at(job({}))).toBe("publishing");
    expect(at(job({ blocked: "media_missing" }))).toBe("publish-failed");
    expect(at(job({ phase: "cancelled" }))).toBe("draft");
    expect(
      recordStatus(saved, {
        site: "current",
        publication: job({ phase: "verify", publicationId: "version" }),
      }),
    ).toBe("live");
  });

  it("says a deleted record is deleted, whatever else is true", () => {
    expect(
      recordStatus(
        { ...saved, saveFailed: true },
        { site: "current", deleted: true },
      ),
    ).toBe("deleted");
  });
});
