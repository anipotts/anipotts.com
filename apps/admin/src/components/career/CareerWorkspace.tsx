import { KanbanIcon, PaperPlaneTiltIcon } from "@phosphor-icons/react";
import { VStack } from "@astryxdesign/core/VStack";
import { Button } from "@astryxdesign/core/Button";
import { HiddenBadge, WorkspacePage } from "../workspace/Workspace";
import { dayKey } from "../workspace/format";
import {
  Board,
  BoardCell,
  Tile,
  TileDown,
  TileFigure,
} from "../overview/Board";
import { ComingUp } from "./ComingUp";
import { NextStep, trackerHref } from "./NextStep";
import { DAILY_TARGET, useCareerSnapshot } from "./career-snapshot";
import { TrackerFrame, useTrackerRoom } from "./TrackerFrame";

/** The job search. Where it fits, the tracker itself; on a phone or tablet
 * the next step first, in the place Overview has it, then today and what
 * comes after. */
export function CareerWorkspace({ enabled }: { enabled: boolean }) {
  const career = useCareerSnapshot(enabled);
  const { snapshot, status, links, covered } = career;
  const room = useTrackerRoom();
  const tracker = trackerHref(career);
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
  const wide =
    enabled && room !== false && (links || status === "loading") ? (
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
    ) : null;
  if (room && wide) return wide;

  const counted = snapshot?.day === dayKey(Date.now());
  const hidden = enabled && covered;
  const state = hidden
    ? "hidden"
    : enabled && !snapshot && status === "loading"
      ? "loading"
      : "ready";
  const steps = (
    <WorkspacePage title="Career" badge={<HiddenBadge />}>
      <VStack gap={8}>
        <Board label="Career">
          <BoardCell span="next">
            <NextStep enabled={enabled} career={career} />
          </BoardCell>
          <Tile
            name="Applications"
            icon={PaperPlaneTiltIcon}
            href={tracker}
            external
            span="wide"
            state={state}
          >
            {snapshot && !hidden ? (
              <TileFigure
                figure={
                  counted
                    ? `${snapshot.submitted} of ${DAILY_TARGET}`
                    : `${DAILY_TARGET} to send`
                }
                caption={counted ? "sent today" : "none counted yet today"}
              />
            ) : state === "ready" ? (
              <TileDown>
                {enabled ? "Tracker unavailable" : "Not connected"}
              </TileDown>
            ) : (
              <TileFigure figure={null} caption={null} />
            )}
          </Tile>
          <Tile
            name="Today board"
            icon={KanbanIcon}
            href={board || null}
            external
            span="wide"
            state={state}
          >
            {state === "ready" ? (
              <TileDown>
                {board
                  ? "Everything made for today"
                  : links || !enabled
                    ? "No board to open"
                    : "Tracker unavailable"}
              </TileDown>
            ) : (
              <TileFigure figure={null} caption={null} />
            )}
          </Tile>
        </Board>
        <ComingUp
          enabled={enabled}
          career={career}
          title="Coming up"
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
        />
      </VStack>
    </WorkspacePage>
  );
  // Until the browser says how wide it is, both are drawn and the styles show
  // the one that fits, so a phone never starts on the spreadsheet's rows.
  if (room === null && wide)
    return (
      <>
        <div className="career-wide">{wide}</div>
        <div className="career-narrow">{steps}</div>
      </>
    );
  return steps;
}
