import { useState } from "react";
import { BuildingsIcon, ClockIcon } from "@phosphor-icons/react";
import { VStack } from "@astryxdesign/core/VStack";
import { Button } from "@astryxdesign/core/Button";
import {
  DataTable,
  DefinitionList,
  DetailText,
  InlineNotice,
  LoadingSkeleton,
  RelativeTime,
  RowTitle,
  StateNotice,
  WorkspacePage,
  WorkspaceSection,
  HiddenBadge,
  PartDown,
  Withheld,
  type Column,
} from "../workspace/Workspace";
import {
  DAILY_TARGET,
  DueDay,
  careerRows,
  useCareerSnapshot,
  type ActionRow,
} from "./career-snapshot";
import { TrackerFrame, useTrackerRoom } from "./TrackerFrame";
import { dayKey } from "../workspace/format";

/** A step's note under its company on a phone: two lines, and a tap shows
 * the rest, since the row opens nothing. */
function PhoneNote({ children }: { children: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className="career-note"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      <span className="workspace-detail-text">{children}</span>
    </button>
  );
}

const actionColumns = (covered: boolean): Column<ActionRow>[] => [
  {
    key: "company",
    header: "Company",
    priority: 0,
    render: (row) => (
      <RowTitle
        icon={BuildingsIcon}
        kind="Application"
        title={row.company}
        withheld={covered}
        mobile={
          covered ? (
            <Withheld size="line" />
          ) : (
            <PhoneNote>
              {row.role ? `${row.role}, ${row.action}` : row.action}
            </PhoneNote>
          )
        }
      />
    ),
  },
  {
    key: "role",
    header: "Role",
    width: 180,
    priority: 2,
    render: (row) =>
      covered ? (
        <Withheld size="date" />
      ) : (
        <DetailText>{row.role || "Not recorded"}</DetailText>
      ),
  },
  {
    key: "action",
    header: "Next step",
    priority: 3,
    share: 0.5,
    render: (row) =>
      covered ? (
        <Withheld size="note" />
      ) : (
        <DetailText lines={2}>{row.action}</DetailText>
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

export function CareerWorkspace({ enabled }: { enabled: boolean }) {
  const { snapshot, status, links, stale, live, covered, refresh } =
    useCareerSnapshot(enabled);
  const room = useTrackerRoom();
  const columns = actionColumns(covered);
  const tracker =
    links && !covered
      ? `https://docs.google.com/spreadsheets/d/${links.tracker}/edit`
      : null;
  const board = !covered && links?.board;
  const boardLink = board && (
    <Button
      label="Today board"
      href={board}
      target="_blank"
      rel="noopener noreferrer"
    />
  );

  // The spreadsheet itself, wherever it fits. It opens on its own summary, so
  // nothing here repeats it.
  if (enabled && room && (links || status === "loading"))
    return (
      <WorkspacePage
        title="Career"
        fill
        badge={<HiddenBadge />}
        actions={
          tracker && (
            <>
              {boardLink}
              <Button
                label="Open in Sheets"
                href={tracker}
                target="_blank"
                rel="noopener noreferrer"
              />
            </>
          )
        }
      >
        <TrackerFrame tracker={tracker} covered={covered} />
      </WorkspacePage>
    );

  const rows = careerRows(snapshot, covered && enabled);

  return (
    <WorkspacePage
      title="Career"
      badge={<HiddenBadge />}
      meta={
        snapshot && (
          <>
            Updated <RelativeTime value={snapshot.updatedAt} />
          </>
        )
      }
      actions={
        live && (
          <>
            <Button label="Refresh" onClick={refresh} />
            {tracker && (
              <Button
                label="Open tracker"
                href={`${tracker}#gid=26031203`}
                target="_blank"
                rel="noopener noreferrer"
              />
            )}
          </>
        )
      }
    >
      <VStack gap={8}>
        {stale && (
          <InlineNotice
            tone="warning"
            icon={ClockIcon}
            title="These details may be out of date"
          />
        )}
        <WorkspaceSection title="Due" actions={boardLink}>
          {rows?.length ? (
            <DataTable
              rows={rows}
              columns={columns}
              rowKey="id"
              tableId="career-actions"
              phoneDetails
              label="Career actions due"
              noun={["action", "actions"]}
            />
          ) : rows ? (
            <StateNotice kind="empty" title="No actions due" />
          ) : !enabled ? (
            <StateNotice
              kind="not-connected"
              title="The tracker is not connected"
            />
          ) : status === "loading" ? (
            <LoadingSkeleton
              rows={3}
              columns={columns}
              label="career actions"
            />
          ) : (
            <PartDown title="The tracker is unavailable">
              <LoadingSkeleton rows={3} columns={4} label="career actions" />
            </PartDown>
          )}
        </WorkspaceSection>
        <WorkspaceSection
          title="Today"
          actions={
            tracker && (
              <Button
                label="Past opportunities"
                size="sm"
                variant="ghost"
                href={`${tracker}#gid=26031204`}
                target="_blank"
                rel="noopener noreferrer"
              />
            )
          }
        >
          <VStack className="workspace-detail">
            <DefinitionList
              label="Today"
              items={[
                [
                  "Applications",
                  covered ? (
                    <Withheld key="count" size="title" />
                  ) : (
                    snapshot &&
                    (snapshot.day === dayKey(Date.now())
                      ? `${snapshot.submitted} of ${DAILY_TARGET} submitted`
                      : "Not counted yet today")
                  ),
                ],
              ]}
            />
          </VStack>
        </WorkspaceSection>
      </VStack>
    </WorkspacePage>
  );
}
