import { Suspense, lazy, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ClockIcon } from "@phosphor-icons/react";
import { NEXT_STEP_PATH } from "../../lib/admin-routes";
import { useLiveText } from "../../lib/live-clock";
import { Withheld } from "../workspace/Workspace";
import { nextRows, type CareerSnapshot } from "./career-snapshot";
import {
  NEXT_STEP_ID,
  chooseStep,
  stepDue,
  stepTitle,
  useSteps,
} from "./next-step";
import "../../themes/next-step.css";
import "./next-step.css";

const MarkDone = lazy(() => import("./mark-done"));

type Words = {
  /** Who it is for. */
  who: string;
  title: string;
  due: string;
  then: string;
};

/** What the card says when it has no step to show. */
function restingWords(
  enabled: boolean,
  status: CareerSnapshot["status"],
  empty: boolean,
): Words | null {
  if (!enabled)
    return {
      who: "Job tracker",
      title: "The tracker is not connected",
      due: "",
      then: "",
    };
  if (empty)
    return {
      who: "Job tracker",
      title: "Nothing is due",
      due: "The next deadline shows here.",
      then: "",
    };
  if (status === "unavailable")
    return {
      who: "Job tracker",
      title: "The tracker is unavailable",
      due: "Your steps can’t be read right now.",
      then: "",
    };
  return null;
}

export const trackerHref = ({ links, covered }: CareerSnapshot) =>
  links && !covered
    ? `https://docs.google.com/spreadsheets/d/${links.tracker}/edit`
    : null;

/**
 * The next step of the job search: one card, the same size and in the same
 * place on Overview, its own page and Career, so only its words ever change.
 * `opened` is the step's own page, where Open has nothing left to do and the
 * tracker takes its place.
 */
export function NextStep({
  enabled,
  career,
  opened = false,
}: {
  enabled: boolean;
  career: CareerSnapshot;
  opened?: boolean;
}) {
  const { snapshot, status, covered, stale, marks, refresh } = career;
  const [saving, setSaving] = useState(false);
  const rows = nextRows(snapshot, false);
  const { current, after, place: at, total } = useSteps(rows);
  const due = useLiveText(
    (now) => (current ? stepDue(current.due, now) : ""),
    Date.now(),
  );
  const next = after[0];
  const hidden = enabled && covered;
  const words: Words | null = hidden
    ? null
    : current
      ? {
          who:
            [current.company, current.role].filter(Boolean).join(", ") ||
            "Job tracker",
          title: stepTitle(current.action),
          due,
          then: next
            ? `Then: ${stepTitle(next.action)}`
            : "Nothing else is due",
        }
      : restingWords(enabled, status, rows?.length === 0);
  const waiting = !words && !hidden;
  const tracker = trackerHref(career);
  // Where Done can be shown it leads, and the way onward follows it.
  const lead = marks ? "next-step-onward" : "next-step-main";
  const onward =
    opened || (words && !current) ? (
      <Button
        className={lead}
        label="Open tracker"
        href={tracker ?? undefined}
        isDisabled={!tracker}
        target="_blank"
        rel="noopener noreferrer"
      >
        {marks ? "Tracker" : "Open tracker"}
      </Button>
    ) : (
      <Button
        className={lead}
        label="Open"
        href={current && !hidden ? NEXT_STEP_PATH : undefined}
        isDisabled={!current || hidden}
      />
    );
  const idleDone = (
    <Button className="next-step-main" label="Done" isDisabled />
  );
  const failed = enabled && !hidden && !current && status === "unavailable";
  return (
    <VStack
      as="section"
      id={NEXT_STEP_ID}
      tabIndex={-1}
      aria-label="Next step"
      aria-busy={waiting || undefined}
      className={`next-step${waiting ? " workspace-loading" : ""}`}
    >
      {waiting && (
        <span className="sr-only" role="status">
          Loading the next step
        </span>
      )}
      <HStack hAlign="between" vAlign="center" className="next-step-top">
        <HStack gap={2} vAlign="center">
          <ClockIcon size={18} weight="regular" aria-hidden="true" />
          <span>{stale && current ? "Next, may be out of date" : "Next"}</span>
        </HStack>
        {hidden || waiting ? (
          <Withheld />
        ) : (
          current && (
            <span>
              {at} of {total}
            </span>
          )
        )}
      </HStack>
      {/* A new step's words fade in where the last one's were. */}
      <VStack
        key={words ? `${words.who}:${words.title}` : "none"}
        className="next-step-words"
      >
        <Text maxLines={1} className="next-step-who" color="inherit">
          {words ? words.who : <Withheld size="title" />}
        </Text>
        <Heading level={2} className="next-step-title" color="inherit">
          {!words ? (
            <Withheld size="note" />
          ) : current && !opened ? (
            <a href={NEXT_STEP_PATH}>{words.title}</a>
          ) : (
            words.title
          )}
        </Heading>
        <Text maxLines={1} className="next-step-due" color="inherit">
          {words ? words.due : <Withheld size="note" />}
        </Text>
      </VStack>
      <HStack gap={2} className="next-step-actions">
        {failed ? (
          <Button
            className="next-step-main"
            label="Try again"
            onClick={refresh}
          />
        ) : marks ? (
          snapshot?.canFinish ? (
            <Suspense fallback={idleDone}>
              <MarkDone
                career={career}
                step={current}
                next={next}
                isDisabled={hidden}
                saving={saving}
                setSaving={setSaving}
              />
            </Suspense>
          ) : (
            idleDone
          )
        ) : (
          onward
        )}
        {marks && onward}
        <Button
          label="Later"
          isDisabled={!next || hidden || saving}
          onClick={() => next && chooseStep(next)}
        />
      </HStack>
      <Text maxLines={1} className="next-step-then" color="inherit">
        {words ? words.then : <Withheld size="title" />}
      </Text>
    </VStack>
  );
}
