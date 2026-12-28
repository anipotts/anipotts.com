import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  Board,
  BoardCell,
  DefinitionList,
  HiddenBadge,
  Withheld,
  WorkspacePage,
} from "../workspace/Workspace";
import { ComingUp } from "./ComingUp";
import { NextStep } from "./NextStep";
import { DueDay, nextRows, useCareerSnapshot } from "./career-snapshot";
import { useSteps } from "./next-step";

/** The next step opened: its card where Overview has it, the whole note
 * beside it, and the steps after it. */
export function StepPage({ enabled }: { enabled: boolean }) {
  const career = useCareerSnapshot(enabled);
  const { current } = useSteps(nextRows(career.snapshot, false));
  const waiting = enabled && !current && career.status === "loading";
  const bars = career.covered || waiting;
  return (
    <WorkspacePage
      title="Next step"
      parent={{ label: "Career", href: "/career" }}
      badge={<HiddenBadge />}
    >
      <VStack gap={8}>
        <Board>
          <BoardCell span="next">
            <NextStep enabled={enabled} career={career} opened />
          </BoardCell>
          <BoardCell span="beside">
            <VStack
              className={`board-tile board-note${waiting ? " workspace-loading" : ""}`}
            >
              {current || bars ? (
                <>
                  <DefinitionList
                    label="This step"
                    items={[
                      ["Company", current ? current.company : <Withheld />],
                      [
                        "Role",
                        current ? (
                          current.role || "Not recorded"
                        ) : (
                          <Withheld size="title" />
                        ),
                      ],
                      [
                        "Due",
                        current ? (
                          <DueDay day={current.due} />
                        ) : (
                          <Withheld size="date" />
                        ),
                      ],
                    ]}
                  />
                  {current ? (
                    <Text className="board-note-text">{current.action}</Text>
                  ) : (
                    <>
                      <Withheld size="line" />
                      <Withheld size="line" />
                    </>
                  )}
                </>
              ) : (
                <Text color="secondary">No step to show.</Text>
              )}
            </VStack>
          </BoardCell>
        </Board>
        <ComingUp enabled={enabled} career={career} title="After this" />
      </VStack>
    </WorkspacePage>
  );
}
