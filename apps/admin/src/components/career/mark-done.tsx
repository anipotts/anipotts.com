/** Done on the next step, loaded only where a step can be marked: ap-mini clears it in the tracker, the card moves on,
 * and a toast that lies over the page offers it back. */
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

export default function MarkDone({
  career: { drop, reread },
  step,
  next,
  isDisabled,
  saving,
  setSaving,
}: {
  career: CareerSnapshot;
  step: ActionRow | undefined;
  /** The step the card moves on to. */
  next: ActionRow | undefined;
  isDisabled: boolean;
  saving: boolean;
  setSaving: (saving: boolean) => void;
}) {
  const toast = useToast();

  /** `again` keeps the way to ask once more, where asking can still work. */
  const failed = (error: unknown, again?: () => void) => {
    reread();
    const changed =
      error instanceof CareerWriteError && error.reason === "changed";
    toast({
      type: "error",
      body: problem(error),
      uniqueID: TOAST,
      endContent: again && !changed && (
        <Button label="Try undo again" size="sm" onClick={again} />
      ),
    });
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
      failed(error, () => void takeBack(step, key));
    }
  };

  const markDone = async (step: ActionRow) => {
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

  return (
    <Button
      className="next-step-main"
      label="Done"
      isDisabled={isDisabled || !step}
      isLoading={saving}
      onClick={() => step && void markDone(step)}
    />
  );
}
