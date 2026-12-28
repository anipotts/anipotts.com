import { workflowProviders } from "@anipotts/content/public/providers";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { HStack } from "@astryxdesign/core/HStack";
import { PlusIcon } from "@phosphor-icons/react";
import {
  STEP_LIMITS,
  workflowSteps,
  type WorkflowStepEdit,
} from "../../lib/workflow-steps";
import { Button } from "../workspace/WorkspaceControls";
import { PartActions } from "./RowAction";

type Props = {
  data: unknown;
  disabled?: boolean;
  onEdit: (edit: WorkflowStepEdit) => void;
};

/** What can be done to a step, above its first field. */
export function WorkflowStepActions({
  data,
  path,
  disabled,
  onEdit,
}: Props & { path: string[] }) {
  if (path[1] !== "steps" || path[3] !== "label") return null;
  const index = Number(path[2]);
  const count = workflowSteps(data).length;
  return (
    <PartActions
      title={`Step ${index + 1}`}
      name={`step ${index + 1}`}
      index={index}
      count={count}
      canRemove={count > STEP_LIMITS.min}
      disabled={disabled}
      onMove={(direction) => onEdit({ type: "move", index, direction })}
      onRemove={() => onEdit({ type: "remove", index })}
    />
  );
}

export function AddWorkflowStep({ data, disabled, onEdit }: Props) {
  if (workflowSteps(data).length >= STEP_LIMITS.max) return null;
  return (
    <HStack gap={1} className="editor-add-row">
      <Button
        label="Add step"
        size="sm"
        variant="ghost"
        icon={<PlusIcon weight="regular" aria-hidden="true" />}
        isDisabled={disabled}
        onClick={() => onEdit({ type: "add" })}
      />
    </HStack>
  );
}

const apps = Object.entries(workflowProviders)
  .map(([value, { label }]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** The apps the page draws beside a part of the workflow: the everyday
 * sources after the introduction, a step's own after its text. */
export function WorkflowApps({
  data,
  path,
  disabled,
  onChange,
}: {
  data: unknown;
  path: string[];
  disabled?: boolean;
  onChange: (path: string[], value: string[]) => void;
}) {
  const workflow = (
    data as {
      workflow?: { sources?: string[]; steps?: { marks?: string[] }[] };
    }
  ).workflow;
  const isIntro = path[1] === "intro";
  if (!isIntro && (path[1] !== "steps" || path[3] !== "detail")) return null;
  const at = isIntro
    ? ["workflow", "sources"]
    : ["workflow", "steps", path[2]!, "marks"];
  const value = isIntro
    ? workflow?.sources
    : workflow?.steps?.[Number(path[2])]?.marks;
  return (
    <MultiSelector
      label={isIntro ? "Everyday apps" : `Step ${Number(path[2]) + 1} apps`}
      hasSearch
      triggerDisplay="labels"
      options={apps}
      value={value ?? []}
      isDisabled={disabled}
      onChange={(next) => onChange(at, next)}
    />
  );
}
