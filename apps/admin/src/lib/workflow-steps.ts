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
