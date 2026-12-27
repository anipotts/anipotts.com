import { ClockIcon, BuildingsIcon } from "@phosphor-icons/react";
import { useHidePrivate } from "../../lib/hide-private";
import {
  DAILY_TARGET,
  DueDay,
  nextRows,
  useCareerSnapshot,
  type ActionRow,
} from "../career/career-snapshot";
import { dayKey } from "../workspace/format";
import {
  DataTable,
  DetailText,
  InlineNotice,
  LoadingSkeleton,
  PartDown,
  RowTitle,
  StateNotice,
  Withheld,
  WorkspaceSection,
  type Column,
} from "../workspace/Workspace";

const whose = (row: ActionRow) =>
  [row.company, row.role].filter(Boolean).join(", ");

const columns = (covered: boolean): Column<ActionRow>[] => [
  {
    key: "action",
    header: "Next step",
    priority: 0,
    render: (row) => (
      <RowTitle
        icon={BuildingsIcon}
        kind="Application"
        title={covered ? row.company : row.action || "No next step recorded"}
        withheld={covered}
        href="/career"
        mobile={
          covered ? (
            <Withheld size="line" />
          ) : (
            <DetailText>{whose(row)}</DetailText>
          )
        }
      />
    ),
  },
  {
    key: "company",
    header: "Company",
    priority: 2,
    share: 0.45,
    min: 140,
    offPhone: true,
    render: (row) =>
      covered ? (
        <Withheld size="note" />
      ) : (
        <DetailText>{whose(row)}</DetailText>
      ),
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

/** The job tracker's next steps and today's count, first on Overview. */
export function JobSearch({ enabled }: { enabled: boolean }) {
  const { snapshot, status, stale } = useCareerSnapshot(enabled);
  const covered = useHidePrivate();
  const rows = nextRows(snapshot, covered);
  const loading = (
    <LoadingSkeleton
      rows={3}
      lines="phone"
      columns={columns(covered)}
      label="job search steps"
    />
  );
  return (
    <WorkspaceSection
      title="Job search"
      href="/career"
      meta={
        snapshot && !covered && snapshot.day === dayKey(Date.now())
          ? `${snapshot.submitted} of ${DAILY_TARGET} applications sent today`
          : undefined
      }
    >
      {stale && (
        <InlineNotice
          tone="warning"
          icon={ClockIcon}
          title="These details may be out of date"
        />
      )}
      {rows?.length ? (
        <DataTable
          rows={rows}
          columns={columns(covered)}
          rowKey="id"
          tableId="overview-career"
          phoneDetails
          label="Job search steps"
          noun={["step", "steps"]}
        />
      ) : rows ? (
        <StateNotice kind="empty" title="No steps due" />
      ) : !enabled ? (
        <StateNotice
          kind="not-connected"
          title="The tracker is not connected"
        />
      ) : status === "loading" ? (
        loading
      ) : (
        <PartDown title="The tracker is unavailable">{loading}</PartDown>
      )}
    </WorkspaceSection>
  );
}
