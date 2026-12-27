import { AdminPortalScope } from "../workspace/AdminUI";
import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import type { Editor } from "@tiptap/react";
import { VStack } from "@astryxdesign/core/VStack";
import { usePopover } from "@astryxdesign/core/Popover";

/** Astryx owns dismissal and focus trapping; the editor selection supplies the anchor. */
export function SelectionOverlay({
  editor,
  label,
  onClose,
  onApply,
  children,
}: {
  editor: Editor | null;
  /** What the panel is for, read out when it opens. */
  label: string;
  onClose: () => void;
  onApply: () => void;
  children: ReactNode;
}) {
  if (!editor) return null;
  return (
    <LinkOverlay
      editor={editor}
      label={label}
      onClose={onClose}
      onApply={onApply}
    >
      {children}
    </LinkOverlay>
  );
}

/** The link panel's width and its gutter: it keeps the page's side gutter
 * on a phone, so it is never clipped at the screen edge. */
const GUTTER = "var(--admin-gutter, var(--spacing-4))";
const PANEL_WIDTH = `min(calc(var(--spacing-10) * 9), calc(100vw - 2 * ${GUTTER}))`;

function LinkOverlay({
  editor,
  label,
  onClose,
  onApply,
  children,
}: {
  editor: Editor;
  label: string;
  onClose: () => void;
  onApply: () => void;
  children: ReactNode;
}) {
  const composing = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const panel = useRef<HTMLFormElement>(null);
  useLayoutEffect(
    () => () => {
      // Core hands focus back too, but that jumps a long article to its top.
      if (
        !editor.isDestroyed &&
        panel.current?.contains(document.activeElement)
      )
        editor.view.dom.focus({ preventScroll: true });
    },
    [editor],
  );
  const popover = usePopover({
    dialogLabel: label,
    hasCloseButton: false,
    onHide: () => {
      const active = document.activeElement;
      const restoreFocus =
        !active ||
        active === document.body ||
        overlay.current.contentRef.current?.contains(active);
      close.current();
      if (restoreFocus && !editor.isDestroyed)
        editor.commands.focus(undefined, { scrollIntoView: false });
    },
  });
  const overlay = useRef(popover);
  overlay.current = popover;
  const anchor = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const position = () => {
      if (!anchor.current || editor.isDestroyed) return;
      const point = editor.view.coordsAtPos(editor.state.selection.from);
      anchor.current.style.left = `clamp(${GUTTER}, ${point.left}px, calc(100vw - ${GUTTER} - ${PANEL_WIDTH}))`;
      anchor.current.style.top = `clamp(var(--spacing-4), ${point.bottom}px, calc(100dvh - var(--spacing-4)))`;
    };
    position();
    overlay.current.show();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [editor]);
  return (
    <>
      <VStack
        width={0}
        height={0}
        aria-hidden="true"
        style={{
          position: "fixed",
          pointerEvents: "none",
        }}
        ref={(element) => {
          anchor.current = element;
          popover.triggerRef(element);
        }}
      />
      {popover.render(
        <form
          ref={panel}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDownCapture={(event) => {
            if (
              event.key === "Enter" &&
              (composing.current ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229)
            )
              event.preventDefault();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!composing.current) onApply();
          }}
        >
          <AdminPortalScope>{children}</AdminPortalScope>
        </form>,
        {
          placement: "below",
          alignment: "start",
          className: "editor-link-overlay",
          style: {
            width: PANEL_WIDTH,
            maxHeight: "calc(100dvh - var(--spacing-8))",
            overflowY: "auto",
          },
        },
      )}
    </>
  );
}
