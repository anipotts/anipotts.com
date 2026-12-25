import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const OPEN_MS = 250;
const LEAVE_MS = 160;
const EDGE = 12;
const GAP = 8;

/** One card is open at a time across the page. A link holds nothing but a
 * timer until its card opens, so a page can have hundreds of them. */
let closeCurrent: (() => void) | null = null;

/** Beside the line of the link that was pointed at, inside the viewport. */
function place(card: HTMLElement, anchor: HTMLElement, x: number | null) {
  const lines = [...anchor.getClientRects()];
  const line =
    lines.find((rect) => x !== null && x >= rect.left && x <= rect.right) ??
    lines[0] ??
    anchor.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const wide = document.documentElement.clientWidth;
  const high = window.innerHeight;
  const below = line.bottom + GAP;
  const above = line.top - GAP - height;
  const top = below + height + EDGE > high && above >= EDGE ? above : below;
  const left = Math.min(line.left - EDGE, wide - width - EDGE);
  card.style.top = `${Math.max(EDGE, Math.min(top, high - height - EDGE))}px`;
  card.style.left = `${Math.max(EDGE, left)}px`;
}

function Card({
  id,
  anchor,
  x,
  role,
  onClose,
  onEnter,
  onLeave,
  children,
}: {
  id: string;
  anchor: HTMLElement;
  x: number | null;
  role: "tooltip" | "note";
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = card.current!;
    // The top layer keeps the card clear of every scrolling container.
    node.showPopover?.();
    place(node, anchor, x);
  }, [anchor, x]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    const press = (event: Event) => {
      const target = event.target as Node;
      if (!card.current?.contains(target) && !anchor.contains(target))
        onClose();
    };
    const scroll = (event: Event) => {
      if (!card.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div
      ref={card}
      id={id}
      role={role}
      popover="manual"
      className="wiki-article-card"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      {children}
    </div>,
    anchor.closest(".wiki") ?? document.body,
  );
}

/** A card that opens from a link on hover or keyboard focus. Touch never
 * opens it by itself; `toggle` does, for a link whose tap should. */
export function useArticlePopover(role: "tooltip" | "note") {
  const id = useId();
  const [open, setOpen] = useState<{
    anchor: HTMLElement;
    x: number | null;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    if (closeCurrent === close) closeCurrent = null;
    setOpen(null);
  }, []);
  const show = useCallback(
    (anchor: HTMLElement, x: number | null) => {
      clearTimeout(timer.current);
      if (closeCurrent !== close) closeCurrent?.();
      closeCurrent = close;
      setOpen({ anchor, x });
    },
    [close],
  );
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (closeCurrent === close) closeCurrent = null;
    },
    [close],
  );
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(close, LEAVE_MS);
  };
  const stay = () => clearTimeout(timer.current);
  return {
    close,
    toggle: (anchor: HTMLElement) => (open ? close() : show(anchor, null)),
    trigger: {
      "aria-describedby": open ? id : undefined,
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === "touch") return;
        stay();
        if (open) return;
        const anchor = event.currentTarget;
        const x = event.clientX;
        timer.current = setTimeout(() => show(anchor, x), OPEN_MS);
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "touch") leave();
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.currentTarget.matches(":focus-visible"))
          show(event.currentTarget, null);
      },
      onBlur: close,
    },
    card: (children: () => ReactNode) =>
      open && (
        <Card
          id={id}
          role={role}
          anchor={open.anchor}
          x={open.x}
          onClose={close}
          onEnter={stay}
          onLeave={leave}
        >
          {children()}
        </Card>
      ),
  };
}
