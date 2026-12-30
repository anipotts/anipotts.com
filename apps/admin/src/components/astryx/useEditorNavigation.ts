import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import type { DraftSession } from "../../lib/draft-session";
import { COMPACT_MAX_WIDTH } from "../../lib/admin-sidebar";
import {
  adminNavigationEvent,
  commitAdminNavigation,
} from "../../lib/editorial-navigation";
import { moveView, pageTop } from "../../lib/motion";
import { rememberedPlace, rememberPlace } from "../../lib/editor-place";
import { restoreViewScroll } from "../../lib/view-scroll";
import { PANEL_MIN_WIDTH } from "./SplitView";
import {
  readRecordWorkspaceState,
  recordWorkspaceUrl,
  type RecordWorkspaceState,
  type RecordPanel as PanelName,
} from "../../lib/record-workspace-state";

const inputSelector = 'input, textarea, [contenteditable="true"]';
const inputIn = (element?: HTMLElement) =>
  element?.querySelector<HTMLElement>(inputSelector);

const scrollSurface = () =>
  window.innerWidth <= COMPACT_MAX_WIDTH
    ? null
    : document.getElementById("astryx-app-shell-main");
const scrolledTo = () => scrollSurface()?.scrollTop ?? window.scrollY;
const workspaceUrl = (state: RecordWorkspaceState) =>
  recordWorkspaceUrl(window.location.pathname, window.location.search, state);

type NavigationOptions = {
  record: EditorialRecord;
  session: DraftSession;
  isOpen: boolean;
  autoFocus: boolean;
  previewSupported: boolean;
  loadAttempt: number;
  holdForMedia: () => boolean;
  warn: (message: string) => void;
};

/** Keep the record URL, visible panel and writing position together.
 * Leaving the record waits for a save. Moving within it keeps the draft alive. */
export function useEditorNavigation({
  record,
  session,
  isOpen,
  autoFocus,
  previewSupported,
  loadAttempt,
  holdForMedia,
  warn,
}: NavigationOptions) {
  const [workspace, setWorkspace] = useState<RecordWorkspaceState>({
    view: "edit",
    panel: null,
  });
  const { view, panel } = workspace;
  // Transitions may delay rendering. Back and Forward need the latest target immediately.
  const workspaceState = useRef(workspace);
  const sourceRequested = useRef(false);
  if (view === "source") sourceRequested.current = true;
  const navigationGeneration = useRef(0);
  const invalidateNavigation = () => ++navigationGeneration.current;
  /** False once the author has moved to another view. */
  const sameView = () => {
    const navigation = navigationGeneration.current;
    return () => navigation === navigationGeneration.current;
  };
  const workspaceActions = useRef<{
    preview: () => Promise<void>;
    history: () => Promise<void>;
  } | null>(null);
  const autoFocused = useRef(!autoFocus);
  const editScroll = useRef(0);
  const lastEditingFocus = useRef<HTMLElement | null>(null);
  const previousView = useRef("edit");
  const fieldElements = useRef(new Map<string, HTMLElement>());
  const requestedEditingField = useRef<string | null>(null);
  const fieldFocusFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (fieldFocusFrame.current !== null)
        cancelAnimationFrame(fieldFocusFrame.current);
    },
    [],
  );
  /** Goes to the field that was asked for. False when none was, or when it
   * isn't on screen. */
  const showRequestedField = () => {
    const requested = requestedEditingField.current;
    requestedEditingField.current = null;
    if (!requested) return false;
    const target =
      inputIn(fieldElements.current.get(requested)) ??
      document.querySelector<HTMLElement>(
        '.record-workspace-main [aria-invalid="true"]',
      );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", behavior: "instant" });
    return Boolean(target);
  };
  useEffect(() => {
    const previous = previousView.current;
    previousView.current = view;
    if (view !== "edit" || previous === "edit") return;
    const frame = requestAnimationFrame(() => {
      if (showRequestedField()) return;
      if (lastEditingFocus.current?.isConnected)
        lastEditingFocus.current.focus({ preventScroll: true });
      const surface = scrollSurface();
      if (surface) surface.scrollTop = editScroll.current;
      else window.scrollTo({ top: editScroll.current, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [view]);
  const leavePending = useRef(false);
  /** Remembers how far down the text the author is. */
  const leavePlace = () => {
    if (session.current)
      rememberPlace(
        record,
        workspaceState.current.view === "edit"
          ? scrolledTo()
          : editScroll.current,
      );
  };
  const leaveDocument = useEffectEvent(async (href: string) => {
    if (holdForMedia()) return;
    // Loading and failed initial reads have no editable state to flush.
    if (!session.current) {
      commitAdminNavigation(href);
      return;
    }
    if (leavePending.current) return;
    leavePending.current = true;
    invalidateNavigation();
    const current = sameView();
    const typing = session.typing;
    try {
      await session.save();
      if (!current()) return;
      if (
        session.current?.status !== "saved" ||
        session.state.buffered ||
        typing !== session.typing
      ) {
        // The banner above the text says what to do about a failed save.
        if (!session.current?.saveFailed && !session.current?.conflict)
          warn("Still saving. Try again in a moment.");
        else pageTop();
        return;
      }
      leavePlace();
      commitAdminNavigation(href);
    } catch {
      if (current())
        warn("Couldn’t save before leaving. Your edits are still here.");
    } finally {
      leavePending.current = false;
    }
  });
  useEffect(() => {
    const requested = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string")
        return;
      event.preventDefault();
      void leaveDocument(event.detail);
    };
    const linked = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      const url = new URL(anchor.href);
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      )
        return;
      event.preventDefault();
      void leaveDocument(anchor.href);
    };
    // It saves by itself. The habit still works, without the browser offering
    // to save the page as a file.
    const saveKey = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "s" ||
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      if (session.current) void session.save();
    };
    window.addEventListener(adminNavigationEvent, requested);
    window.addEventListener("keydown", saveKey);
    document.addEventListener("click", linked);
    return () => {
      window.removeEventListener(adminNavigationEvent, requested);
      window.removeEventListener("keydown", saveKey);
      document.removeEventListener("click", linked);
    };
  }, []);
  function navigateWorkspace(
    next: RecordWorkspaceState,
    write: "push" | "replace" | null = "push",
  ) {
    if (holdForMedia()) {
      // Back/Forward has already changed the URL. Keep it aligned with the
      // retained editor while the selected image is still being processed.
      if (write === null)
        window.history.replaceState(
          window.history.state,
          "",
          workspaceUrl(workspaceState.current),
        );
      return;
    }
    // A view or panel with nothing to show falls back to the editor.
    if (next.panel === "properties" && record.kind === "page")
      next = { ...next, panel: null };
    if (next.view === "preview" && !previewSupported)
      next = { ...next, view: "edit" };
    invalidateNavigation();
    const previous = workspaceState.current;
    if (previous.view === "edit" && next.view !== "edit") {
      editScroll.current = scrolledTo();
    }
    session.handOver();
    workspaceState.current = next;
    const show = () => {
      // Another view starts at the top; a panel leaves the page where it is.
      if (write && previous.view !== next.view) pageTop();
      setWorkspace((visible) =>
        visible.view === next.view && visible.panel === next.panel
          ? visible
          : next,
      );
    };
    // A narrower screen's drawer or sheet brings its own motion.
    if (write !== "replace" && window.innerWidth >= PANEL_MIN_WIDTH)
      moveView(show);
    else show();
    if (write) {
      const url = workspaceUrl(next);
      if (write === "replace")
        window.history.replaceState(window.history.state, "", url);
      else if (url !== window.location.pathname + window.location.search)
        window.history.pushState(null, "", url);
      window.dispatchEvent(new Event("admin:workspace-navigation"));
    }
    const initialize = write === "replace";
    if (next.view === "preview" && (initialize || previous.view !== next.view))
      void workspaceActions.current?.preview();
    if (
      next.panel === "history" &&
      (initialize || previous.panel !== next.panel)
    )
      void workspaceActions.current?.history();
  }
  const readLocation = useEffectEvent((write: "replace" | null) =>
    navigateWorkspace(readRecordWorkspaceState(window.location.search), write),
  );

  function openView(view: RecordWorkspaceState["view"]) {
    navigateWorkspace({ view, panel: null });
  }
  function openPanel(next: PanelName | null) {
    navigateWorkspace({ ...workspaceState.current, panel: next });
  }
  useEffect(() => {
    const onPopState = () => readLocation(null);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (autoFocused.current || !isOpen) return;
    autoFocused.current = true;
    const frame = requestAnimationFrame(() => {
      const [, next] = [...fieldElements.current.values()];
      inputIn(next)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);
  // A piece opens where it was left. It is on screen once its text is, and
  // leaving can be a click, a closed tab or a phone put away.
  useEffect(() => {
    if (!isOpen) return;
    const top = autoFocus ? 0 : rememberedPlace(record);
    const stop =
      top && workspaceState.current.view === "edit"
        ? restoreViewScroll({ main: top, document: top })
        : undefined;
    const onHide = () => {
      if (document.visibilityState === "hidden") leavePlace();
    };
    window.addEventListener("pagehide", leavePlace);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      stop?.();
      window.removeEventListener("pagehide", leavePlace);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [isOpen]);
  useEffect(() => {
    if (isOpen) readLocation("replace");
  }, [isOpen, loadAttempt]);
  /** Take the author to what needs their attention, wherever it lives. */
  const goToField = (key: string) => {
    if (
      record.kind !== "page" &&
      !fieldElements.current.has(key) &&
      !["story", "technical", "media", "body"].includes(key.split(".")[0]!)
    ) {
      navigateWorkspace({ view: "edit", panel: "properties" });
      return;
    }
    requestedEditingField.current = key;
    if (view !== "edit") openView("edit");
    // Already there, so nothing changes view and the marks come first.
    else fieldFocusFrame.current = requestAnimationFrame(showRequestedField);
  };
  /** Return in a title moves to the next field's own input. */
  const focusAfterTitle = (keys: string[]) => {
    for (const key of keys) {
      const target = inputIn(fieldElements.current.get(key));
      if (target) {
        target.focus();
        return;
      }
    }
  };
  /** Writing continues in the part that was just added. */
  const focusAdded = (added: string | null) => {
    if (added)
      requestAnimationFrame(() =>
        inputIn(
          document.getElementById(added) ?? fieldElements.current.get(added),
        )?.focus(),
      );
  };

  return {
    view,
    panel,
    openView,
    openPanel,
    sameView,
    invalidateNavigation,
    workspaceActions,
    sourceRequested: sourceRequested.current,
    goToField,
    focusAfterTitle,
    focusAdded,
    registerField(key: string, element: HTMLElement | null) {
      if (element) fieldElements.current.set(key, element);
      else fieldElements.current.delete(key);
    },
    rememberFocus(target: EventTarget) {
      if (target instanceof HTMLElement && target.matches(inputSelector))
        lastEditingFocus.current = target;
    },
  };
}
