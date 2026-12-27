import { expect, it } from "vitest";
import type { Draft } from "../editorial/draft-store";
import { editSessions } from "./edit-history";

const record = { kind: "writing", id: "test" } as const;
const written = "A paragraph that took some time to write. ".repeat(5);
const save = (revision: number, seconds: number, body: string) =>
  ({
    revision,
    updatedAt: seconds * 1000,
    source: `---\ntitle: Test\n---\n${body}`,
  }) as Draft;
/** The revisions an author can go back to, newest first. */
const rows = (...history: Draft[]) =>
  editSessions(record, history.reverse(), false).map(
    (session) => session.latest.revision,
  );

it("reads quick saves as one sitting, and a pause as a new one", () => {
  expect(
    rows(
      save(1, 0, "One"),
      save(2, 5, "One two"),
      save(3, 9, "One too"),
      save(4, 9 + 601, "One too many"),
    ),
  ).toEqual([4, 3]);
});

it("keeps the text from before it was cleared or replaced", () => {
  expect(
    rows(
      save(1, 0, "One"),
      save(2, 5, written),
      save(3, 9, ""),
      save(4, 12, "Starting over"),
    ),
  ).toEqual([4, 2]);
  expect(
    rows(save(1, 0, written), save(2, 5, "x".repeat(written.length))),
  ).toEqual([2, 1]);
});
