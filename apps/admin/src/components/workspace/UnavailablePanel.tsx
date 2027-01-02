import type { Ref } from "react";
import { SplitPanel, useSplitView } from "../astryx/SplitView";
import { RecordHeader } from "./RecordHeader";

/** A missing selection still owns a history entry and a way back. Never echo its id. */
export function UnavailablePanel({
  id,
  title,
  backLabel,
  panelRef,
  onClose,
}: {
  id: string;
  title: string;
  backLabel: string;
  panelRef: Ref<HTMLElement>;
  onClose: () => void;
}) {
  const split = useSplitView();
  return (
    <SplitPanel
      ref={panelRef}
      id={id}
      tabIndex={-1}
      aria-label={title}
      onClose={onClose}
      backLabel={backLabel}
      header={<RecordHeader title={title} level={split ? 2 : 1} />}
    >
      {null}
    </SplitPanel>
  );
}
