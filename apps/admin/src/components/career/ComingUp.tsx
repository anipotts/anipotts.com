import type { ReactNode } from "react";
import { BuildingsIcon } from "@phosphor-icons/react";
import {
  DataTable,
  LoadingSkeleton,
  RowTitle,
  StateNotice,
  Withheld,
  WorkspaceSection,
  type Column,
} from "../workspace/Workspace";
import {
  DueDay,
  nextRows,
  type ActionRow,
  type CareerSnapshot,
} from "./career-snapshot";
import { NEXT_STEP_ID, chooseStep, stepTitle, useSteps } from "./next-step";

/** The row leaves the list for the card, and focus goes with it, which also
 * brings the card back into view on a phone. */
function putOnCard(row: ActionRow) {
  chooseStep(row);
  document.getElementById(NEXT_STEP_ID)?.focus();
}

const columns = (covered: boolean): Column<ActionRow>[] => [
  {
    key: "step",
    header: "Step",
    priority: 0,
    render: (row) => (
      <RowTitle
        icon={BuildingsIcon}
        kind="Application"
        title={stepTitle(row.action)}
        withheld={covered}
        onSelect={covered ? undefined : () => putOnCard(row)}
        mobile={covered ? <Withheld size="line" /> : row.company}
      />
    ),
  },
  {
    key: "company",
    header: "Company",
    width: 200,
    priority: 2,
    offPhone: true,
    render: (row) => (covered ? <Withheld /> : row.company),
  },
  {
    key: "due",
    header: "Due",
    width: 132,
    priority: 1,
    render: (row) =>
      covered ? <Withheld size="date" /> : <DueDay day={row.due} />,
  },
];

/** The steps after the one on the card. Choosing one puts it on the card. */
export function ComingUp({
  enabled,
  career,
  title,
  actions,
}: {
  enabled: boolean;
  career: CareerSnapshot;
  title: string;
  actions?: ReactNode;
}) {
  const { snapshot, status, covered } = career;
  const hidden = enabled && covered;
  const rows = nextRows(snapshot, hidden);
  const { after } = useSteps(rows);
  // The card already says that there is no tracker to read.
  if (!enabled || (!rows && status === "unavailable")) return null;
  const list = hidden ? rows : rows && after;
  return (
    <WorkspaceSection title={title} actions={actions}>
      {!list ? (
        <LoadingSkeleton
          rows={3}
          columns={columns(false)}
          lines="phone"
          label="the steps after this"
        />
      ) : list.length ? (
        <DataTable
          rows={list}
          columns={columns(hidden)}
          rowKey="id"
          tableId="career-steps"
          phoneDetails
          label={title}
          noun={["step", "steps"]}
          interactive={!hidden}
        />
      ) : (
        <StateNotice kind="empty" title="Nothing else is due" />
      )}
    </WorkspaceSection>
  );
}
