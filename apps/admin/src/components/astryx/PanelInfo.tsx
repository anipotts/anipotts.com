import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { usePopover } from "@astryxdesign/core/Popover";
import { VStack } from "@astryxdesign/core/VStack";
import { InfoIcon, XIcon } from "@phosphor-icons/react";
import { AdminPortalScope } from "../workspace/AdminUI";

const LABEL = "Details";

/**
 * An open item's facts, behind one button in its bar. Beside the list they
 * open under the item's name, over its content; as the page they are a bottom
 * sheet. `details` is null while the item is read: the button holds its place.
 */
export function PanelInfo({
  details,
  beside,
  anchor,
}: {
  details: ReactNode | null;
  beside: boolean;
  /** What the list opens under: the panel's bar and title together. */
  anchor: React.RefObject<HTMLElement | null>;
}) {
  const trigger = useRef<HTMLSpanElement>(null);
  const finalFocus = useRef<HTMLElement | null>(null);
  const [sheet, setSheet] = useState(false);
  // Not in the page until it is first asked for, then kept for its closing.
  const [asked, setAsked] = useState(false);
  const popover = usePopover({
    dialogLabel: LABEL,
    isModal: false,
    // The list is read, not filled in: focus lands on it, not on a copy
    // button at its end.
    hasAutoFocus: false,
    hasCloseButton: false,
    className: "panel-info-popover",
    onShow: () =>
      requestAnimationFrame(() =>
        popover.contentRef.current?.focus({ preventScroll: true }),
      ),
    onHide: () => {
      const active = document.activeElement;
      if (
        active === document.body ||
        popover.contentRef.current?.contains(active)
      )
        trigger.current?.querySelector("button")?.focus();
    },
  });
  const { triggerRef } = popover;
  useEffect(() => {
    triggerRef(beside ? anchor.current : null);
    return () => triggerRef(null);
  }, [anchor, beside, triggerRef]);
  // One layout's list never stays open in the other.
  const latest = useRef(popover);
  latest.current = popover;
  useEffect(() => {
    if (beside) setSheet(false);
    else if (latest.current.isOpen) latest.current.hide();
  }, [beside]);
  const isOpen = beside ? popover.isOpen : sheet;
  return (
    <>
      <span
        ref={trigger}
        className="panel-info"
        data-open={isOpen ? "true" : undefined}
      >
        <Button
          label={LABEL}
          tooltip={LABEL}
          isIconOnly
          size="sm"
          variant="ghost"
          isDisabled={details === null}
          icon={<InfoIcon weight="regular" aria-hidden="true" />}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          onClick={() => {
            if (beside) return popover.toggle();
            finalFocus.current =
              trigger.current?.querySelector("button") ?? null;
            setAsked(true);
            setSheet(true);
          }}
        />
      </span>
      {beside &&
        popover.render(details, {
          placement: "below",
          alignment: "end",
        })}
      {!beside && asked && (
        <BottomSheet
          padding={0}
          label={LABEL}
          isOpen={sheet}
          onOpenChange={setSheet}
          finalFocusRef={finalFocus}
          height="hug"
          className="panel-info-sheet"
        >
          <AdminPortalScope>
            {/* The top clears the sheet's grab handle. The button's glyph, not its
                44px target, sits on the list's edge. */}
            <HStack
              hAlign="between"
              vAlign="center"
              paddingBlockStart={3}
              paddingInlineStart={4}
              paddingInlineEnd={1}
            >
              <Heading level={2} className="panel-info-title">
                {LABEL}
              </Heading>
              <Button
                label="Close details"
                tooltip="Close details"
                isIconOnly
                size="sm"
                variant="ghost"
                icon={<XIcon weight="regular" aria-hidden="true" />}
                onClick={() => setSheet(false)}
              />
            </HStack>
            <VStack paddingInline={4} paddingBlockEnd={6}>
              {details}
            </VStack>
          </AdminPortalScope>
        </BottomSheet>
      )}
    </>
  );
}
