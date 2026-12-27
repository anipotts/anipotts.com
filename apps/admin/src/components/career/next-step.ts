/** Which step the next step card shows. It is one choice for the whole app,
 * so Overview, the step's own page and Career always show the same one. Kept
 * in memory only: a reload starts from the earliest step again. */
import { useSyncExternalStore } from "react";
import { watchProtectedSession } from "../../lib/protected-admin-json";
import { dayKey, dayLabel } from "../workspace/format";
import type { ActionRow } from "./career-snapshot";

/** The card, for what puts a step on it from further down the page. */
export const NEXT_STEP_ID = "next-step";

let chosen: string | null = null;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

/** A step without its place in the list, which moves as others are done. */
const stepKey = ({ company, role, action, due }: ActionRow) =>
  JSON.stringify([company, role, action, due]);
/** A step entered twice counts once, or Later could never pass it. */
const distinct = (rows: readonly ActionRow[]) => [
  ...new Map(rows.map((row) => [stepKey(row), row])).values(),
];

export function chooseStep(row: ActionRow | null): void {
  chosen = row && stepKey(row);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  stopWatching ??= watchProtectedSession(() => chooseStep(null));
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
  };
}
const read = () => chosen;
const onServer = () => null;

export type Steps = {
  current: ActionRow | undefined;
  /** The others, in the order Later brings them up. */
  after: ActionRow[];
  /** Where the current one stands, from 1. */
  place: number;
  total: number;
};

export function useSteps(listed: readonly ActionRow[] = []): Steps {
  const rows = distinct(listed);
  const key = useSyncExternalStore(subscribe, read, onServer);
  const at = Math.max(
    0,
    rows.findIndex((row) => stepKey(row) === key),
  );
  return {
    current: rows[at],
    after: [...rows.slice(at + 1), ...rows.slice(0, at)],
    place: at + 1,
    total: rows.length,
  };
}

/** Longer than two lines of the card on a phone. */
const LONG_TITLE = 60;

/** The first sentence of a step, for its heading, or its first clause where
 * that sentence runs on. The whole note is on the step's page. */
export function stepTitle(action: string): string {
  const text = action.trim();
  if (!text) return "No next step recorded";
  const [first] = /^.{12,}?(?=[.!?;:](?:\s|$)|\n)/.exec(text) ?? [text];
  if (first!.length <= LONG_TITLE) return first!;
  return /^.{12,60}?(?=,\s)/.exec(first!)?.[0] ?? first!;
}

/** "Overdue, was due Thu, Dec 3", "Due today", "Due tomorrow". */
export function stepDue(due: string | null, now = Date.now()): string {
  if (!due) return "No date";
  const label =
    due === dayKey(now + 24 * 3_600_000)
      ? "tomorrow"
      : dayLabel(due, now).replace(/^(?:Today|Yesterday)$/, (word) =>
          word.toLowerCase(),
        );
  return due < dayKey(now) ? `Overdue, was due ${label}` : `Due ${label}`;
}
