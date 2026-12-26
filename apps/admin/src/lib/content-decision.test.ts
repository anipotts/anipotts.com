import { expect, it } from "vitest";
import { contentDecision, decisionHref } from "./content-decision";
const record = {
  title: "Post",
  href: "/content/writing/post",
  status: "published",
};
it("keeps unchanged public content quiet and offers review only for actual edits", () => {
  expect(contentDecision(record)).toEqual({ priority: 4 });
  expect(contentDecision({ ...record, changesPending: true })).toMatchObject({
    detail: "Unpublished edits",
    action: "Review changes",
    view: "review",
  });
});
it("says nothing beside a chip that already names the state", () => {
  // Draft and Hidden are the chip's words already.
  expect(
    contentDecision({ ...record, status: "draft" }).detail,
  ).toBeUndefined();
  expect(
    contentDecision({ ...record, status: "hidden" }).detail,
  ).toBeUndefined();
});
it("distinguishes private drafts and visibility changes without implying readiness", () => {
  expect(
    contentDecision({ ...record, status: "draft", changesPending: true }),
  ).toMatchObject({ action: "Continue draft", view: "edit" });
  expect(
    contentDecision({
      ...record,
      changesPending: true,
      intendedVisibility: "draft",
    }),
  ).toMatchObject({
    detail: "Public to Hidden",
    view: "review",
  });
  expect(
    contentDecision({
      ...record,
      status: "draft",
      changesPending: true,
      intendedVisibility: "published",
    }),
  ).toMatchObject({ detail: "Hidden to Public", view: "review" });
  expect(
    contentDecision({ ...record, intendedVisibility: "draft" }).action,
  ).toBeUndefined();
});
it("preserves restricted and review-only capabilities", () => {
  expect(
    contentDecision({
      ...record,
      changesPending: true,
      capabilities: { editable: false, previewable: true, reviewOnly: false },
    }).action,
  ).toBeUndefined();
  expect(
    contentDecision({
      ...record,
      changesPending: true,
      capabilities: { editable: false, previewable: false, reviewOnly: true },
    }).action,
  ).toBeUndefined();
});
it("opens exact record review without publishing and retains library return filters", () => {
  expect(
    decisionHref(
      "/content/writing/post?returnTo=%2Fcontent%3Fq%3Dpost",
      "review",
    ),
  ).toBe("/content/writing/post?returnTo=%2Fcontent%3Fq%3Dpost&view=review");
  expect(decisionHref("/data/records", "review")).toBe("/data/records");
});

it("does not call unchecked private state up to date during an inventory failure", () => {
  expect(contentDecision(record, false)).toEqual({
    unavailable: true,
    priority: 3,
  });
  expect(
    contentDecision(
      { ...record, privateRevision: 2, changesPending: true },
      false,
    ).action,
  ).toBe("Review changes");
});
