import React, {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { Button } from "@astryxdesign/core/Button";
import {
  ArrowBendUpLeftIcon,
  CaretDownIcon,
  CaretUpIcon,
  XIcon,
} from "@phosphor-icons/react";
import { PanelInfo } from "./PanelInfo";

/**
 * A list and its open item: a Data record, an alert, a job's run history.
 * Data and Observability pages put a list and a SplitPanel in it; the
 * geometry lives in styles/shell.css ("Right panel").
 *
 * - From PANEL_MIN_WIDTH an open panel is a sidebar on the right that mirrors
 *   the one on the left: full height, on the same ground, with the page's
 *   inset sheet between them. The page and the panel scroll on their own,
 *   and the panel's bar and title stay pinned.
 * - Narrower (tablets, phones), an open panel is the page: the list steps
 *   aside and the panel scrolls with the page, under the sticky top bar.
 *
 * `useSplitView()` tells the parts CSS cannot decide, such as the panel
 * heading's level, whether the panel is beside the list.
 */
export const PANEL_MIN_WIDTH = 1160;
const PANEL_QUERY = `(min-width: ${PANEL_MIN_WIDTH}px)`;

/** What opens a row or a card in the list, in the order it is shown. */
const OPENERS = "[data-row-link], .ops-card-link";
const isOpenRow = (node: Element) =>
  node.getAttribute("aria-current") === "true" ||
  node.getAttribute("aria-pressed") === "true";
/** Controls that use the up and down arrows themselves. */
const OWNS_ARROWS =
  "input, textarea, select, [contenteditable='true'], [role='menu'], [role='listbox'], [role='radiogroup'], [role='dialog'], dialog";

type Place = { index: number; total: number };
type PanelNav = {
  place: Place | null;
  step: (by: 1 | -1) => void;
};
const NavContext = createContext<PanelNav | null>(null);

const SplitContext = createContext(false);

/** Whether the enclosing SplitView holds its panel beside the list. */
export function useSplitView(): boolean {
  return useContext(SplitContext);
}

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Whether the window is wide enough to hold a panel beside its page. False
 * on the server and at first paint; CSS lays the panel out at the same width
 * on its own, so nothing moves when this settles. */
export function usePanelBeside(): boolean {
  const [beside, setBeside] = useState(false);
  useIsomorphicLayoutEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(PANEL_QUERY);
    const measure = () => setBeside(query.matches);
    measure();
    query.addEventListener?.("change", measure);
    return () => query.removeEventListener?.("change", measure);
  }, []);
  return beside;
}

export function SplitView({
  list,
  panel,
  className,
  listClassName,
}: {
  list: ReactNode;
  /** The open item's SplitPanel; null or undefined when nothing is open. */
  panel?: ReactNode;
  className?: string;
  /** Extra classes for the list column, such as a list container name. */
  listClassName?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const split = usePanelBeside();
  const [place, setPlace] = useState<Place | null>(null);
  const open = panel !== null && panel !== undefined && panel !== false;
  // What the list opens, in its own order. An item listed twice, such as a
  // sync on Status, counts once, where it comes first.
  const rows = () => {
    const seen = new Set<string>();
    const found = frame.current?.querySelectorAll<HTMLElement>(
      `:scope > .admin-split-grid > .admin-split-list :is(${OPENERS})`,
    );
    return [...(found ?? [])].filter((row) => {
      const href = row.getAttribute("href");
      if (!href) return true;
      return !seen.has(href) && seen.add(href);
    });
  };
  // The list decides the order: whatever it shows, sorted, filtered or
  // grouped, is what previous and next step through.
  const locate = () => {
    const all = open ? rows() : [];
    const index = all.findIndex(isOpenRow);
    const next = index < 0 ? null : { index, total: all.length };
    setPlace((now) =>
      now?.index === next?.index && now?.total === next?.total ? now : next,
    );
  };
  useIsomorphicLayoutEffect(locate);
  // A table folds its groups and loads rows without drawing this again.
  const latest = useRef(locate);
  useIsomorphicLayoutEffect(() => {
    latest.current = locate;
  });
  useEffect(() => {
    const list = frame.current?.querySelector(
      ":scope > .admin-split-grid > .admin-split-list",
    );
    if (!open || !list || typeof MutationObserver === "undefined") return;
    const watch = new MutationObserver(() => latest.current());
    watch.observe(list, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [open]);
  const step = (by: 1 | -1) => {
    const all = rows();
    const index = all.findIndex(isOpenRow);
    if (index < 0) return;
    const target = all[index + by];
    target?.click();
    target?.scrollIntoView?.({ block: "nearest" });
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const by =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : null;
    if (!open || !by || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const target = event.target as Element;
    if (target.closest(OWNS_ARROWS)) return;
    // From a row, the panel itself or its bar. Inside the panel's body the
    // arrows keep scrolling what is being read.
    if (
      !target.matches(`${OPENERS}, .admin-split-panel`) &&
      !target.closest(".admin-split-panel-bar")
    )
      return;
    event.preventDefault();
    step(by);
  };
  return (
    <SplitContext value={split}>
      <NavContext value={{ place, step }}>
        <div
          ref={frame}
          onKeyDown={onKeyDown}
          className={className ? `admin-split ${className}` : "admin-split"}
        >
          <div className="admin-split-grid" data-panel-open={open}>
            <div
              className={
                listClassName
                  ? `admin-split-list ${listClassName}`
                  : "admin-split-list"
              }
            >
              {list}
            </div>
            {open && panel}
          </div>
        </div>
      </NavContext>
    </SplitContext>
  );
}

/** The panel's first line, the same on every screen: the row before and
 * after, where it sits in the list, its details, and the way out. As the page the way out
 * leads the line, as a way back. Both are written and the width shows one
 * (styles/shell.css), so the server's first paint is the browser's. */
function PanelBar({
  onClose,
  closeLabel,
  backLabel,
  end,
  details,
}: {
  onClose: () => void;
  closeLabel: string;
  backLabel: string;
  end?: ReactNode;
  details?: ReactNode;
}) {
  const nav = useContext(NavContext);
  const place = nav?.place;
  const control = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    isDisabled = false,
  ) => (
    <Button
      label={label}
      tooltip={label}
      isIconOnly
      size="sm"
      variant="ghost"
      icon={icon}
      onClick={onClick}
      isDisabled={isDisabled}
    />
  );
  return (
    <div className="admin-split-panel-bar">
      <span className="admin-split-page-only">
        {control(
          backLabel,
          <ArrowBendUpLeftIcon weight="regular" aria-hidden="true" />,
          onClose,
        )}
      </span>
      {nav && place && place.total > 1 && (
        <>
          {control(
            "Previous",
            <CaretUpIcon weight="regular" aria-hidden="true" />,
            () => nav.step(-1),
            place.index === 0,
          )}
          {control(
            "Next",
            <CaretDownIcon weight="regular" aria-hidden="true" />,
            () => nav.step(1),
            place.index === place.total - 1,
          )}
          <span className="admin-split-panel-place">
            {place.index + 1} of {place.total}
          </span>
        </>
      )}
      <span className="admin-split-panel-end">
        <span className="admin-split-page-only">{end}</span>
        {details}
        <span className="admin-split-beside-only">
          {control(
            closeLabel,
            <XIcon weight="regular" aria-hidden="true" />,
            onClose,
          )}
        </span>
      </span>
    </div>
  );
}

/** The open item: its bar and title stay pinned while its body scrolls.
 * Extra props (aria-label, tabIndex, id) reach the section. */
export const SplitPanel = forwardRef<
  HTMLElement,
  {
    header?: ReactNode;
    onClose?: () => void;
    closeLabel?: string;
    backLabel?: string;
    /** Ends the bar when the panel is the page, such as the clock. */
    barEnd?: ReactNode;
    /** The item's facts, history and ids (InfoList), behind the bar's Details
     * button. Null while the item is read; left out, there is no button. It needs
     * the bar, so `onClose` too. */
    details?: ReactNode;
    children: ReactNode;
  } & Omit<HTMLAttributes<HTMLElement>, "children">
>(function SplitPanel(
  {
    header,
    onClose,
    closeLabel = "Close",
    backLabel = "Back",
    barEnd,
    details,
    children,
    className,
    ...rest
  },
  ref,
) {
  const beside = useSplitView();
  const top = useRef<HTMLDivElement>(null);
  return (
    <section
      ref={ref}
      className={
        className ? `admin-split-panel ${className}` : "admin-split-panel"
      }
      {...rest}
    >
      {(header !== undefined || onClose) && (
        <div ref={top} className="admin-split-panel-header">
          {onClose && (
            <PanelBar
              onClose={onClose}
              closeLabel={closeLabel}
              backLabel={backLabel}
              end={barEnd}
              details={
                details !== undefined && (
                  <PanelInfo details={details} beside={beside} anchor={top} />
                )
              }
            />
          )}
          {header}
        </div>
      )}
      <div className="admin-split-panel-body">{children}</div>
    </section>
  );
});
