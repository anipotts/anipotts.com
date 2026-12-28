import { parseEditorialSource } from "@anipotts/content/editorial/source";

/** The Systems page's drawing has room for these many steps. */
export const STEP_LIMITS = { min: 2, max: 5 } as const;

export type WorkflowStepEdit =
  | { type: "add" }
  | { type: "remove"; index: number }
  | { type: "move"; index: number; direction: -1 | 1 };

type Step = { id?: unknown };

export function workflowSteps(data: unknown): Step[] {
  const steps = (data as { workflow?: { steps?: unknown } } | null)?.workflow
    ?.steps;
  return Array.isArray(steps) ? (steps as Step[]) : [];
}

/** Moves whole YAML nodes, so a step keeps everything written beside it. */
export function editWorkflowSteps(
  source: string,
  edit: WorkflowStepEdit,
): string {
  const parsed = parseEditorialSource(source);
  const steps = workflowSteps(parsed.data);
  const path = ["workflow", "steps"];
  if (edit.type === "add") {
    if (steps.length >= STEP_LIMITS.max) return source;
    const ids = new Set(steps.map((step) => step.id));
    let number = steps.length + 1;
    while (ids.has(`step-${number}`)) number += 1;
    parsed.document.addIn(
      path,
      parsed.document.createNode({
        id: `step-${number}`,
        label: "",
        detail: "",
        marks: [],
      }),
    );
  } else {
    if (!(edit.index in steps)) return source;
    if (edit.type === "remove") {
      if (steps.length <= STEP_LIMITS.min) return source;
      parsed.document.deleteIn([...path, edit.index]);
    } else {
      const other = edit.index + edit.direction;
      if (!(other in steps)) return source;
      const node = parsed.document.getIn([...path, edit.index], true);
      parsed.document.setIn(
        [...path, edit.index],
        parsed.document.getIn([...path, other], true),
      );
      parsed.document.setIn([...path, other], node);
    }
  }
  const yaml = parsed.document
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/gu, parsed.newline);
  return `${parsed.opening}${yaml}${parsed.closing}${parsed.body}`;
}
