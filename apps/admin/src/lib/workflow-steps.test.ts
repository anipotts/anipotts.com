import { expect, it } from "vitest";
import { editWorkflowSteps } from "./edit-workflow-steps";
import { workflowSteps } from "./workflow-steps";
import { parseEditorialSource } from "@anipotts/content/editorial/source";

const source = `---
title: systems
workflow:
  steps:
    # Keep this beside its step.
    - id: outcome
      label: one
      custom: kept
    - id: work
      label: two
---
`;
const ids = (text: string) =>
  workflowSteps(parseEditorialSource(text).data).map((step) => step.id);

it("adds, moves and removes whole steps", () => {
  const added = editWorkflowSteps(source, { type: "add" });
  expect(ids(added)).toEqual(["outcome", "work", "step-3"]);
  const moved = editWorkflowSteps(added, {
    type: "move",
    index: 0,
    direction: 1,
  });
  expect(ids(moved)).toEqual(["work", "outcome", "step-3"]);
  expect(moved).toContain("custom: kept");
  const removed = editWorkflowSteps(moved, { type: "remove", index: 0 });
  expect(ids(removed)).toEqual(["outcome", "step-3"]);
  // A removed step's name is never handed to another one.
  expect(ids(editWorkflowSteps(removed, { type: "add" }))).toEqual([
    "outcome",
    "step-3",
    "step-4",
  ]);
});

it("stays within what the page can draw", () => {
  expect(editWorkflowSteps(source, { type: "remove", index: 0 })).toBe(source);
  let full = source;
  for (let count = 0; count < 6; count += 1)
    full = editWorkflowSteps(full, { type: "add" });
  expect(ids(full)).toHaveLength(5);
  expect(
    editWorkflowSteps(source, { type: "move", index: 1, direction: 1 }),
  ).toBe(source);
});
