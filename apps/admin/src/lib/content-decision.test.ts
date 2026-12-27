import { expect, it } from "vitest";
import { contentDecision } from "./content-decision";

const record = {
  title: "Post",
  href: "/content/writing/post",
  status: "published",
};

it("points out only what is live with newer text, and puts it first", () => {
  expect(contentDecision(record)).toEqual({ edited: false, priority: 4 });
  expect(contentDecision({ ...record, changesPending: true })).toEqual({
    edited: true,
    priority: 0,
  });
  // The Draft and Hidden chips already say these are not on the website.
  for (const [status, priority] of [
    ["draft", 1],
    ["hidden", 4],
  ] as const)
    expect(
      contentDecision({ ...record, status, changesPending: true }),
    ).toEqual({ edited: false, priority });
});

it("says nothing about records this app cannot edit", () => {
  expect(
    contentDecision({
      ...record,
      changesPending: true,
      capabilities: { editable: false, previewable: false, reviewOnly: true },
    }),
  ).toEqual({ edited: false, priority: 3 });
});

it("says when the private draft could not be read, unless it is known", () => {
  expect(contentDecision(record, false)).toEqual({
    edited: false,
    unavailable: true,
    priority: 3,
  });
  expect(
    contentDecision(
      { ...record, privateRevision: 2, changesPending: true },
      false,
    ),
  ).toEqual({ edited: true, priority: 0 });
});
