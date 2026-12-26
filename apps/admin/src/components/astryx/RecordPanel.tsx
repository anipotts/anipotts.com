import { AdminPortalScope } from "../workspace/AdminUI";
import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading } from "@astryxdesign/core/Heading";
import { IconButton } from "./WritingControls";
import { XIcon } from "@phosphor-icons/react";
import { BREAKPOINT_MIN } from "../../lib/breakpoints";
import { PANEL_MIN_WIDTH } from "./SplitView";

export type RecordPanelMode = "inspector" | "drawer" | "sheet";
/** Phones get a sheet, desktops the right panel every list uses
 * (styles/shell.css, "Right panel"), and the widths between a drawer. */
export function recordPanelMode(viewportWidth: number): RecordPanelMode {
  if (viewportWidth < BREAKPOINT_MIN.medium) return "sheet";
  return viewportWidth >= PANEL_MIN_WIDTH ? "inspector" : "drawer";
}

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** `review` never sits inline: a wide dialog, and a tall sheet on phones.
   * Properties and History are half-height sheets on phones. */
  form?: "panel" | "review";
};

/** Mount beside the document in a `data-record-workspace` region when open. */
export function RecordPanel({
  title,
  onClose,
  children,
  form = "panel",
}: Props) {
  const marker = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [mode, setMode] = useState<RecordPanelMode | null>(null);
  const titleId = useId();
  const currentMode = useRef(mode);
  currentMode.current = mode;
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      // Native modal dialogs own their focus restoration. For a nonmodal panel,
      // restore only when the focus being removed actually belongs to this panel.
      const active = document.activeElement;
      const shouldRestore =
        currentMode.current === "inspector" && marker.current?.contains(active);
      const target = opener.current;
      if (!shouldRestore || !target?.isConnected) return;
      queueMicrotask(() => {
        const now = document.activeElement;
        if (target.isConnected && (now === document.body || now === active))
          target.focus({ preventScroll: true });
      });
    };
  }, []);
  // Before paint, so the panel is there for its own opening (lib/motion.ts).
  useLayoutEffect(() => {
    const measure = () => {
      const next = recordPanelMode(window.innerWidth);
      setMode(form === "review" && next === "inspector" ? "drawer" : next);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [form]);
  useEffect(() => {
    if (mode === "inspector") heading.current?.focus({ preventScroll: true });
  }, [mode, title]);
  const dismiss = (open: boolean) => {
    // The SDK's body Escape stack dismisses its menu after the sheet handler.
    // Keep that key owned by the open menu; native cancellation is prevented
    // by AdminPortalScope before it reaches the enclosing dialog.
    if (
      !open &&
      !marker.current?.querySelector('[role="menu"][data-state="open"]')
    )
      close.current();
  };
  return (
    <VStack ref={marker} className="record-panel-host">
      {mode === "inspector" ? (
        <LayoutPanel
          className="record-inspector"
          width="var(--admin-panel-size)"
          padding={0}
          role="complementary"
          label={title}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.defaultPrevented &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.stopPropagation();
              close.current();
            }
          }}
        >
          <VStack gap={4}>
            <HStack
              gap={2}
              hAlign="between"
              vAlign="center"
              className="record-inspector-bar"
            >
              <Heading ref={heading} id={titleId} level={2} tabIndex={-1}>
                {title}
              </Heading>
              <IconButton
                label={`Close ${title.toLowerCase()}`}
                tooltip={`Close ${title.toLowerCase()}`}
                size="sm"
                variant="ghost"
                icon={<XIcon size={18} aria-hidden="true" />}
                onClick={onClose}
              />
            </HStack>
            {children}
          </VStack>
        </LayoutPanel>
      ) : mode === "sheet" ? (
        <BottomSheet
          padding={0}
          label={title}
          isOpen
          onOpenChange={dismiss}
          purpose="form"
          height={form === "review" ? "tall" : "50dvh"}
          className="record-panel-sheet"
        >
          <VStack gap={4} padding={3}>
            <HStack gap={2} hAlign="between" vAlign="center">
              <Heading level={2} id={titleId}>
                {title}
              </Heading>
              <IconButton
                label={`Close ${title.toLowerCase()}`}
                tooltip={`Close ${title.toLowerCase()}`}
                variant="ghost"
                icon={<XIcon size={18} aria-hidden="true" />}
                onClick={onClose}
              />
            </HStack>
            <AdminPortalScope>{children}</AdminPortalScope>
          </VStack>
        </BottomSheet>
      ) : mode ? (
        <Dialog
          isOpen
          onOpenChange={dismiss}
          purpose="form"
          variant="standard"
          width={
            form === "review"
              ? "min(64rem, calc(100vw - 2 * var(--admin-gutter, 16px)))"
              : "min(calc(var(--spacing-10) * 10), 100vw)"
          }
          maxHeight={
            form === "review"
              ? "calc(100dvh - 2 * var(--admin-gutter, 16px) - env(safe-area-inset-top) - env(safe-area-inset-bottom))"
              : "100dvh"
          }
          position={
            form === "review" ? undefined : { top: 0, bottom: 0, end: 0 }
          }
          className={`record-panel-dialog${form === "review" ? " record-review-dialog" : ""}`}
        >
          <Layout
            height="fill"
            header={<DialogHeader title={title} onOpenChange={dismiss} />}
            content={
              <LayoutContent padding={4}>
                <AdminPortalScope>{children}</AdminPortalScope>
              </LayoutContent>
            }
          />
        </Dialog>
      ) : null}
    </VStack>
  );
}
