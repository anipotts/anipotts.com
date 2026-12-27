/** Done on the next step: ap-mini clears it in the tracker, the card moves on,
 * and a toast that lies over the page offers it back. */
import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import {
  CareerWriteError,
  markStepDone,
  undoStepDone,
} from "../../lib/career-write";
import type { ActionRow, CareerSnapshot } from "./career-snapshot";
import { chooseStep } from "./next-step";

const TOAST = "career-step";
/** Long enough to notice a slip and reach for Undo. */
const UNDO_MS = 12_000;

const problem = (error: unknown) =>
  error instanceof CareerWriteError && error.reason === "changed"
    ? "The tracker has changed. Check this step there."
    : "No answer from the tracker. It is safe to try again.";

export function useMarkDone({ drop, reread }: CareerSnapshot) {
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const failed = (error: unknown) => {
    reread();
    toast({ type: "error", body: problem(error), uniqueID: TOAST });
  };

  const takeBack = async (step: ActionRow, key: string) => {
    toast({
      body: "Putting it back",
      uniqueID: TOAST,
      isAutoHide: false,
    });
    try {
      await undoStepDone(key);
      chooseStep(step);
      reread();
      toast({ body: "Back on your list", uniqueID: TOAST });
    } catch (error) {
      failed(error);
    }
  };

  const markDone = async (step: ActionRow, next: ActionRow | undefined) => {
    setSaving(true);
    try {
      const key = await markStepDone(step);
      chooseStep(next ?? null);
      drop(step);
      toast({
        body: "Marked done",
        uniqueID: TOAST,
        autoHideDuration: UNDO_MS,
        endContent: (
          <Button
            label="Undo"
            size="sm"
            onClick={() => void takeBack(step, key)}
          />
        ),
      });
    } catch (error) {
      failed(error);
    } finally {
      setSaving(false);
    }
  };

  return { saving, markDone };
}
