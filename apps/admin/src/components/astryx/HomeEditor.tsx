import { COMPACT_MAX_WIDTH } from "../../lib/admin-sidebar";
import { projectRecordIdentity } from "../../lib/project-identity";
import { AuthReentry } from "./AuthReentry";
import { editorialReturnPath } from "../../lib/editorial-return-path";
import {
  AdminRequestError,
  protectedSessionIsLocked,
  watchProtectedSession,
} from "../../lib/protected-admin-json";
import { EditorToolBoundary } from "./EditorToolBoundary";
import {
  adminNavigationEvent,
  commitAdminNavigation,
} from "../../lib/editorial-navigation";
import { editorialRecordSummary } from "../../lib/editorial-record-summary";
import { recordCollection } from "../../lib/editorial-collections";
import {
  dispatchEditorialRecordCreated,
  dispatchEditorialRecordSaved,
} from "../../lib/editorial-inventory-events";
import { RecordPanel } from "./RecordPanel";
import { PANEL_MIN_WIDTH } from "./SplitView";
import { moveView, pageTop } from "../../lib/motion";
import { reconcilePublishedBaseline } from "../../lib/published-baseline";
import {
  readRecordWorkspaceState,
  recordWorkspaceUrl,
  type RecordWorkspaceState,
  type RecordPanel as PanelName,
} from "../../lib/record-workspace-state";
import { logoutGenerationKey } from "../../lib/editorial-logout";
import { SavedArticlePreview } from "./SavedArticlePreview";
import {
  fieldKey,
  readDraftFields,
  requiredField,
} from "../../lib/draft-fields";
import { DraftFields } from "./DraftFields";
import { rememberedPlace, rememberPlace } from "../../lib/editor-place";
import { restoreViewScroll } from "../../lib/view-scroll";
import type { ProjectOption } from "./PageParts";
import type { RecordOption } from "./RecordSelection";
import { workflowSteps, type WorkflowStepEdit } from "../../lib/workflow-steps";
import { editWorkflowSteps } from "../../lib/edit-workflow-steps";
import {
  closedDraft,
  comparisonLoaded,
  DraftSession,
} from "../../lib/draft-session";
import { copyRecord } from "../../lib/copy-record";
import { forwardedSource, recordAddresses } from "../../lib/record-address";
import { SITE_LINKS, type SiteLink } from "../../lib/site-links";
import { RecordAddress } from "./RecordAddress";
import { UnsentTextCopy } from "../../lib/unsent-text";
import { recordChanges } from "../../lib/record-changes";
import {
  addedProjectPart,
  editProjectSections,
  type ProjectSectionEdit,
} from "../../lib/project-sections";
import { editorialImages } from "../../lib/editorial-images";
import { editProjectMedia } from "../../lib/project-media";
import { ProjectSettings } from "./ProjectSettings";
import { ArticleSettings } from "./ArticleSettings";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { recordStatus } from "./SaveStatus";
import { Banner } from "./WritingControls";
import { EditorActionBar, type EditorMenuSection } from "./EditorActionBar";
import { StateNotice } from "../workspace/Workspace";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { useToast } from "@astryxdesign/core/Toast";
import {
  AdminSkeleton,
  RecoveryBanner,
  useEditorLoading,
} from "./AdminFeedback";
import { editorialFields } from "../../lib/editorial-fields";
import { WhatChanged } from "./WhatChanged";
import { PublishSheet, type PublishFix } from "./PublishSheet";
import { RecordHistory } from "./RecordHistory";
import {
  publicationIssueField,
  publicationIssueMessage,
  publicationProblem,
} from "../../lib/publication-diagnostics";
import type { SnapshotIssue } from "@anipotts/content/editorial/snapshot";
import { Button } from "./WritingControls";
import {
  parseEditorialSource,
  validateEditorialSource,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import {
  readSaveResponse,
  saveNeedsComparison,
  saveRefused,
  type SaveState,
} from "../../lib/home-autosave";
import type { Draft } from "../../editorial/draft-store";
import type { HomeBase } from "../../lib/editorial-home-api";
import { discardBody } from "../../lib/response-body";
import {
  editorialAdminJson,
  readEditorialCsrf,
} from "../../lib/editorial-client";
import type { DirectPublicationStatus } from "../../lib/editorial-publication-status";
import {
  noPublication,
  publicationStage,
  PublicationTracker,
  verifiedPublication,
} from "../../lib/publication-tracker";
import {
  publicationStuck,
  PublishError,
  RecordPublisher,
} from "../../lib/record-publisher";
import { emptyProjectParts } from "../../lib/empty-project-parts";
import { previewableSource, visibleSource } from "../../lib/publication-source";
import { publicationGaps } from "../../lib/publication-gaps";
import { clearedSource } from "../../lib/clear-record";
import { rememberDeleted } from "../../lib/deleted-record";
import {
  canUnpublish,
  sourceIsPublic,
  type UnpublishableRecord,
} from "../../lib/editorial-visibility";

type VisiblePublication = DirectPublicationStatus;

type Snapshot = {
  base: HomeBase;
  draft: Draft | null;
  history: Draft[];
  nextBeforeRevision?: number | null;
  publishing: "ready" | "not_configured";
  publication: VisiblePublication | null;
};

const mediaHoldMessage =
  "Finish uploading or close the image crop before leaving this editor.";

const SourceEditor = lazy(() => import("./SourceEditor"));

/** An editorial read's JSON; a refused response throws. */
async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const response = await editorialAdminJson(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    discardBody(response);
    throw new Error("read refused");
  }
  return response.json();
}

/** Why saving stopped for good, for the two answers that trying again cannot
 * change. */
const refusedSaveMessage = (code: SaveState["saveFailureCode"]) =>
  code === "source_too_large"
    ? "This is too long to save. Shorten it, or download a copy."
    : "The server didn’t accept this. Download a copy before you leave.";

type Confirmation = "unpublish" | "discard" | "clear" | "delete";
/** Long enough to notice a slip and reach for Undo. */
const UNDO_MS = 12_000;

/** Tell the library, and through the inventory relay the other open tabs,
 * what an acknowledged draft now says. A row refresh never interrupts the
 * editor, so unreadable metadata is skipped. */
function announceRecordFreshness(
  record: EditorialRecord,
  draft: {
    source: string;
    revision: number;
    updatedAt: number | string;
    discardedAt?: number | null;
  },
  baseSource: string,
  publishedAt?: string,
  bufferedChanges = false,
) {
  try {
    const metadata = parseEditorialSource(draft.source).data as Record<
      string,
      unknown
    >;
    const intended =
      record.kind === "work" ? metadata.public_state : metadata.status;
    if (typeof metadata.title !== "string") return;
    dispatchEditorialRecordSaved({
      record,
      title:
        metadata.title.trim() || !draft.discardedAt
          ? metadata.title
          : record.id,
      summary: editorialRecordSummary(record, metadata) ?? "",
      ...(record.kind === "work"
        ? { projectIdentity: projectRecordIdentity(metadata) }
        : {}),
      revision: draft.revision,
      updatedAt: new Date(draft.updatedAt).toISOString(),
      changesPending:
        !draft.discardedAt && (bufferedChanges || draft.source !== baseSource),
      ...(draft.discardedAt ? { deleted: true as const } : {}),
      ...(typeof intended === "string" ? { intendedVisibility: intended } : {}),
      ...(publishedAt
        ? {
            publishedAt,
            publishedVisibility:
              record.kind === "page"
                ? "published"
                : String(
                    (
                      parseEditorialSource(baseSource).data as Record<
                        string,
                        unknown
                      >
                    )[record.kind === "work" ? "public_state" : "status"],
                  ),
          }
        : {}),
    });
  } catch {
    /* Metadata refresh never interrupts an acknowledged save. */
  }
}

export const HomeEditor = React.memo(HomeEditorImpl);

function HomeEditorImpl({
  record,
  localPreview = false,
  onTitleChange,
  onReady,
  pageTitle,
  homepageWritingOptions = [],
  projectOptions = [],
  siteLinks = [],
  back = { href: "/content/pages", label: "Back to Pages", name: "Pages" },
  publicUrl,
  autoFocus = false,
}: {
  /** Just created: writing continues in the field after the title. */
  autoFocus?: boolean;
  record: EditorialRecord;
  pageTitle?: string;
  homepageWritingOptions?: RecordOption[];
  projectOptions?: ProjectOption[];
  siteLinks?: SiteLink[];
  localPreview?: boolean;
  onTitleChange?: (title: string) => void;
  onReady?: () => void;
  /** The editor bar's way back, usually the library the record came from. */
  back?: { href: string; label: string; name?: string };
  /** The public URL of a site path, themed to match the admin. */
  publicUrl?: (path: string) => string;
}) {
  /** Writing and projects name themselves in their title field; pages keep
   * their page name. */
  const titled = record.kind === "writing" || record.kind === "work";
  const untitled =
    record.kind === "work" ? "Untitled project" : "Untitled article";
  const [barTitle, setBarTitle] = useState(
    pageTitle ?? (titled ? untitled : record.id),
  );
  const previewSupported = !(
    record.kind === "page" && record.id === "newsletter"
  );
  const toast = useToast();
  const sessionLocked = useRef(false);
  const [locked, setLocked] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [historyError, setHistoryError] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const recordQuery = (of: EditorialRecord) =>
    new URLSearchParams(of).toString();
  const query = recordQuery(record);
  const endpoint = (action: string, target = query) =>
    `/api/editorial/${action}?${target}`;
  const [
    { save: state, buffered: bodyDirty, replacement, comparison: compared },
    setDraftState,
  ] = useState(closedDraft);
  const [session] = useState(() => new DraftSession(setDraftState));
  const [unsentCopy] = useState(() => new UnsentTextCopy(record));
  const parsedSource = useMemo(() => {
    if (!state) return null;
    try {
      return parseEditorialSource(state.source);
    } catch {
      return null;
    }
  }, [state?.source]);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const publicBaseSource = useRef<string | null>(null);
  publicBaseSource.current = snapshot?.base.source ?? null;
  const [error, setError] = useState("");
  const [publishIssues, setPublishIssues] = useState<SnapshotIssue[]>([]);
  const [publishFailure, setPublishFailure] = useState<PublishError | null>(
    null,
  );
  useEffect(() => {
    // An edit answers the last problem. Keep the same empty list, or every
    // keystroke renders the editor twice.
    setPublishIssues((issues) => (issues.length ? [] : issues));
    setPublishFailure(null);
  }, [record.kind, record.id, state?.source]);
  /** Say what went wrong over the page, without moving it. */
  const warn = (message: string) =>
    void toast({
      type: "error",
      body: message,
      uniqueID: "editor",
      isAutoHide: true,
      autoHideDuration: UNDO_MS,
    });
  const [tab, setCurrentTab] = useState("edit");
  const sourceRequested = useRef(false);
  if (tab === "source") sourceRequested.current = true;
  const [panel, setPanel] = useState<PanelName | null>(null);
  const workspaceState = useRef<RecordWorkspaceState>({
    view: "edit",
    panel: null,
  });
  const workspaceActions = useRef<{
    preview: () => Promise<void>;
    history: () => Promise<void>;
  } | null>(null);
  const autoFocused = useRef(!autoFocus);
  const workspaceNavigate = useRef<
    (next: RecordWorkspaceState, write: "push" | "replace" | null) => void
  >(() => {});
  const editScroll = useRef(0);
  const scrolledTo = () => {
    const surface =
      window.innerWidth <= COMPACT_MAX_WIDTH
        ? null
        : document.getElementById("astryx-app-shell-main");
    return surface?.scrollTop ?? window.scrollY;
  };
  const lastEditingFocus = useRef<HTMLElement | null>(null);
  const previousTab = useRef("edit");
  const fieldElements = useRef(new Map<string, HTMLElement>());
  const [askedFields, setAskedFields] = useState<Set<string>>(() => new Set());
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
      fieldElements.current
        .get(requested)
        ?.querySelector<HTMLElement>(
          'input, textarea, [contenteditable="true"]',
        ) ??
      document.querySelector<HTMLElement>(
        '.record-workspace-main [aria-invalid="true"]',
      );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", behavior: "instant" });
    return Boolean(target);
  };
  useEffect(() => {
    if (tab === "edit" && previousTab.current !== "edit") {
      const frame = requestAnimationFrame(() => {
        if (showRequestedField()) return;
        if (lastEditingFocus.current?.isConnected)
          lastEditingFocus.current.focus({ preventScroll: true });
        const surface =
          window.innerWidth <= COMPACT_MAX_WIDTH
            ? null
            : document.getElementById("astryx-app-shell-main");
        if (surface) surface.scrollTop = editScroll.current;
        else window.scrollTo({ top: editScroll.current, behavior: "instant" });
      });
      previousTab.current = tab;
      return () => cancelAnimationFrame(frame);
    }
    previousTab.current = tab;
  }, [tab]);
  const mediaPending = useRef(false);
  const pendingMediaSlots = useRef(new Set<string>());
  const mediaAuthorized = useRef(true);
  /** The request each copy was asked for with. One whose answer was lost is
   * asked for again by the same id, so it is confirmed, not made twice. */
  const copyRequests = useRef(new Map<string, string>());
  const [uploadPending, setUploadPending] = useState(false);
  const holdForMedia = () => {
    if (!mediaPending.current) return false;
    warn(mediaHoldMessage);
    return true;
  };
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
  const [previewRevision, setPreviewRevision] = useState<number | null>(null);
  const leaveDocument = async (href: string) => {
    if (holdForMedia()) return;
    // Loading and failed initial reads have no editable state to flush.
    if (!session.current) {
      commitAdminNavigation(href);
      return;
    }
    if (leavePending.current) return;
    leavePending.current = true;
    const navigation = ++navigationGeneration.current;
    const typing = session.typing;
    try {
      await session.save();
      if (navigation !== navigationGeneration.current) return;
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
      if (navigation === navigationGeneration.current)
        warn("Couldn’t save before leaving. Your edits are still here.");
    } finally {
      leavePending.current = false;
    }
  };
  const leaveDocumentRef = useRef(leaveDocument);
  leaveDocumentRef.current = leaveDocument;
  useEffect(() => {
    const requested = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string")
        return;
      event.preventDefault();
      void leaveDocumentRef.current(event.detail);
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
      void leaveDocumentRef.current(anchor.href);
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
  const navigationGeneration = useRef(0);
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
          recordWorkspaceUrl(
            window.location.pathname,
            window.location.search,
            workspaceState.current,
          ),
        );
      return;
    }
    // A view or panel with nothing to show falls back to the editor.
    if (next.panel === "properties" && record.kind === "page")
      next = { ...next, panel: null };
    if (next.view === "preview" && !previewSupported)
      next = { ...next, view: "edit" };
    navigationGeneration.current += 1;
    const previous = workspaceState.current;
    if (previous.view === "edit" && next.view !== "edit") {
      editScroll.current = scrolledTo();
    }
    session.handOver();
    workspaceState.current = next;
    const show = () => {
      // Another view starts at the top; a panel leaves the page where it is.
      if (write && previous.view !== next.view) pageTop();
      setCurrentTab(next.view === "review" ? "publish" : next.view);
      setPanel(next.panel);
    };
    // A narrower screen's drawer or sheet brings its own motion.
    if (write !== "replace" && window.innerWidth >= PANEL_MIN_WIDTH)
      moveView(show);
    else show();
    if (write) {
      const url = recordWorkspaceUrl(
        window.location.pathname,
        window.location.search,
        next,
      );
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
  workspaceNavigate.current = navigateWorkspace;
  function setTab(next: string) {
    if (next === "history") {
      navigateWorkspace({ ...workspaceState.current, panel: "history" });
      return;
    }
    navigateWorkspace({
      view:
        next === "publish" ? "review" : (next as RecordWorkspaceState["view"]),
      panel: null,
    });
  }
  function openPanel(next: PanelName | null) {
    navigateWorkspace({ ...workspaceState.current, panel: next });
  }
  useEffect(() => {
    const onPopState = () =>
      workspaceNavigate.current(
        readRecordWorkspaceState(window.location.search),
        null,
      );
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (autoFocused.current || !state || !snapshot) return;
    autoFocused.current = true;
    const frame = requestAnimationFrame(() => {
      const [, next] = [...fieldElements.current.values()];
      next
        ?.querySelector<HTMLElement>(
          'input, textarea, [contenteditable="true"]',
        )
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [Boolean(state && snapshot)]);
  // A piece opens where it was left. It is on screen once its text is, and
  // leaving can be a click, a closed tab or a phone put away.
  const isOpen = Boolean(state && snapshot);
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
    if (state && snapshot)
      workspaceNavigate.current(
        readRecordWorkspaceState(window.location.search),
        "replace",
      );
  }, [Boolean(state), Boolean(snapshot), loadAttempt]);
  const csrf = useRef("");
  const importInput = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [{ job: publication }, setPublicationState] = useState(noPublication);
  /** The recorded status of one publication; null when none is recorded. */
  async function readPublication(operationId: string, signal?: AbortSignal) {
    const { publication } = await getJson<Pick<Snapshot, "publication">>(
      `${endpoint("publication")}&operationId=${encodeURIComponent(operationId)}`,
      signal,
    );
    return publication ?? null;
  }
  const [tracker] = useState(
    () => new PublicationTracker(readPublication, setPublicationState),
  );
  const [publishing, setPublishing] = useState(false);
  const [baselineRetry, setBaselineRetry] = useState(0);
  const reconciledPublication = useRef<string | null>(null);
  const previewRequest = useRef(0);
  const historyRequest = useRef(0);
  const historyRetryCursor = useRef<number | undefined>(undefined);
  const publishPending = useRef(false);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [working, setWorking] = useState(false);
  async function postRequest(
    action: string,
    body: unknown,
    guard?: () => boolean,
    target?: string,
  ) {
    csrf.current ||= await readEditorialCsrf(AbortSignal.timeout(15000));
    if (sessionLocked.current) throw new Error("session locked");
    if (guard && !guard()) throw new Error("operation no longer current");
    const response = await editorialAdminJson(endpoint(action, target), {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        "X-Editorial-CSRF": csrf.current,
      },
      body: JSON.stringify(body),
    });
    if (response.status === 403) {
      discardBody(response);
      csrf.current = "";
      throw new AdminRequestError("refused");
    }
    return response;
  }
  async function post(action: string, body: unknown, guard?: () => boolean) {
    const response = await postRequest(action, body, guard);
    if (!response.ok && response.status !== 409) {
      discardBody(response);
      throw new Error("save unavailable");
    }
    return response.json();
  }
  const [publisher] = useState(
    () =>
      new RecordPublisher({
        record,
        session,
        tracker,
        post,
        readBase: async () =>
          (await getJson<{ base: HomeBase }>(endpoint("baseline"))).base,
        showBase: (base) =>
          setSnapshot((previous) =>
            previous ? { ...previous, base } : previous,
          ),
        readPublication,
      }),
  );
  useEffect(() => {
    let cancelled = false;
    setError("");
    getJson<Snapshot>(endpoint("record"))
      .then(async (data) => {
        if (cancelled || sessionLocked.current) return;
        setSnapshot(data);
        tracker.show(data.publication ?? null);
        publisher.known =
          !data.draft?.baseSourceSha256 ||
          data.publication?.publicationId === data.base.publicationId
            ? data.base.publicationId
            : data.draft.basePublicationId;
        const source = data.draft?.source ?? data.base.source;
        const revision = data.draft?.revision ?? 0;
        // Words this browser kept because the last save never landed. A
        // deleted record keeps them until it is restored.
        const left = data.draft?.discardedAt ? null : unsentCopy.find();
        if (left?.source === source) unsentCopy.forget();
        const isUnsent = left !== null && left.source !== source;
        session.open(
          {
            source,
            // Saving over a draft that moved on since asks which one to keep.
            revision: isUnsent ? left.revision : revision,
            discarded: Boolean(data.draft?.discardedAt),
          },
          async (input) => {
            // A draft-store refusal is an answer, not a lost response. Other
            // callers keep post(), which treats every such status as a failure.
            const result = await readSaveResponse(
              await postRequest("save", input),
            );
            if (result.ok)
              announceRecordFreshness(
                record,
                result.draft,
                publicBaseSource.current ?? data.base.source,
              );
            return result;
          },
          unsentCopy,
        );
        if (isUnsent) {
          session.edit(left.source);
          void toast({
            body: "Your unsaved words are back",
            uniqueID: "editor",
            autoHideDuration: UNDO_MS,
          });
        }
        onReady?.();
      })
      .catch(() => {
        if (!cancelled) setError("Couldn’t load this draft.");
      });
    return () => {
      cancelled = true;
      navigationGeneration.current += 1;
    };
  }, [loadAttempt]);
  useEffect(() => tracker.watch(), [tracker]);
  useEffect(() => session.attach(), [session]);
  useEffect(() => {
    if (!titled || !state || !parsedSource) return;
    try {
      const title = String(parsedSource.document.get("title") ?? "");
      setBarTitle(title || untitled);
      onTitleChange?.(title);
      document.title = `${title || untitled} | Admin`;
    } catch {
      /* Keep the last valid title while source is being edited. */
    }
  }, [state?.source, titled, untitled, onTitleChange]);
  useEffect(() => {
    const logout = (event: StorageEvent) => {
      // A cross-tab logout must tear down exactly what a same-tab logout does,
      // so it routes through localLogout rather than repeating a subset here.
      if (event.key === logoutGenerationKey) localLogout();
    };
    const localLogout = (reason: unknown = "locked") => {
      // Expiry retains buffered edits without issuing a network save. Explicit
      // logout must discard them and make unmount flush callbacks inert.
      const preserveEdits = typeof reason === "string" && reason !== "logout";
      session.close({ keepText: preserveEdits });
      sessionLocked.current = true;
      setLocked(true);
      navigationGeneration.current++;
      previewRequest.current++;
      historyRequest.current++;
      csrf.current = "";
      if (!preserveEdits) setSnapshot(null);
      setConfirming(null);
      tracker.show(null);
      setBarTitle("Content");
      document.title = "Content | Admin";
      mediaAuthorized.current = false;
    };
    const stopWatching = watchProtectedSession(localLogout);
    window.addEventListener(logoutGenerationKey, localLogout);
    window.addEventListener("storage", logout);
    const guard = (event: BeforeUnloadEvent) => {
      if (session.wouldLoseText() || mediaPending.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      stopWatching();
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("storage", logout);
      window.removeEventListener(logoutGenerationKey, localLogout);
    };
  }, []);
  // A visibility change moves the public base. Once it activates, read the
  // base again so the editor offers the opposite action.
  // Refresh only the public comparison baseline. The live draft/controller and
  // unsaved rich-text buffers must survive publication of an older revision.
  useEffect(() => {
    if (!verifiedPublication(publication) || !snapshot) return;
    const job = publication;
    const identity = `${query}:${job.id}:${job.publicationId}`;
    if (reconciledPublication.current === identity) return;
    const changed = snapshot.base.publicationId !== job.publicationId;
    let cancelled = false;
    const request = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const baseline = changed
      ? editorialAdminJson(endpoint("baseline"), {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        }).then(async (response) => {
          if (!response.ok) {
            discardBody(response);
            throw new Error();
          }
          return (await response.json()).base as HomeBase;
        })
      : Promise.resolve(snapshot.base);
    void baseline
      .then(async (base) => {
        const confirmed = await reconcilePublishedBaseline(job, base);
        if (cancelled) return;
        reconciledPublication.current = identity;
        publicBaseSource.current = confirmed.source;
        setSnapshot((previous) =>
          previous ? { ...previous, base: confirmed } : previous,
        );
        const current = session.current;
        if (current)
          announceRecordFreshness(
            record,
            {
              source: current.source,
              revision: current.revision,
              updatedAt: Date.now(),
            },
            confirmed.source,
            new Date(job.verifiedAt!).toISOString(),
            session.state.buffered,
          );
      })
      .catch(() => {
        if (!cancelled)
          retry = setTimeout(
            () => setBaselineRetry((attempt) => attempt + 1),
            5000,
          );
      });
    return () => {
      cancelled = true;
      clearTimeout(retry);
      request.abort();
    };
  }, [
    publication?.id,
    publication?.phase,
    publication?.publicationId,
    publication?.verifiedAt,
    publication?.blocked,
    publication?.superseded,
    snapshot?.base.publicationId,
    baselineRetry,
    query,
  ]);
  const publishChanges = useMemo(
    () =>
      tab === "publish" && state && snapshot
        ? recordChanges(record, snapshot.base.source, state.source)
        : [],
    [tab, state?.source, snapshot?.base.source, record.kind, record.id],
  );
  // An earlier save whose answer was lost settles itself by looking at what is
  // stored. Only two different texts are a question for the author.
  const unconfirmed = saveNeedsComparison(state?.saveFailureCode);
  const storedDraft =
    state?.conflict?.current ??
    (unconfirmed && comparisonLoaded(compared) ? compared.draft : null);
  useEffect(() => {
    if (unconfirmed && compared.status === "none") void compareSavedDraft();
  }, [unconfirmed, compared.status]);
  const nothingStored =
    state?.conflict?.current === null ||
    (unconfirmed && comparisonLoaded(compared) && !compared.draft);
  useEffect(() => {
    if (
      storedDraft &&
      storedDraft.discardedAt === null &&
      storedDraft.source === session.current?.source
    )
      session.resolve(storedDraft, false);
    else if (nothingStored && session.current) {
      // Nothing to overwrite, so the text on screen starts the draft again.
      session.resolve(null, true);
      void session.save();
    }
  }, [storedDraft, nothingStored]);
  // A save that got no answer keeps trying by itself. Say so over the page.
  const unsent = Boolean(
    state?.saveFailed && !unconfirmed && !saveRefused(state.saveFailureCode),
  );
  useEffect(() => {
    if (!unsent) return;
    return toast({
      type: "error",
      body: "Not saved yet. Your edits are safe while this page is open.",
      uniqueID: "editor-save",
      isAutoHide: false,
      endContent: (
        <Button label="Try now" size="sm" clickAction={() => session.save()} />
      ),
    });
  }, [unsent]);
  /** False once the author has moved to another view. */
  const sameView = () => {
    const navigation = navigationGeneration.current;
    return () => navigation === navigationGeneration.current;
  };
  const compareSavedDraft = () =>
    session.compare(async () => {
      const { draft } = await getJson<{ draft: Draft | null }>(
        endpoint("draft"),
      );
      if (draft === undefined) throw new Error("no draft answer");
      return draft;
    }, sameView());
  const loadingOwned = useEditorLoading(
    !locked && !error && (!state || !snapshot),
  );
  if (locked)
    return (
      <VStack gap={3}>
        <Banner
          role="alert"
          status="warning"
          title="Session ended. Sign in again to resume your saved draft."
        />
        {state && (
          <>
            <p>
              Your unsaved words are kept in this browser. They come back when
              you sign in and open this again.
            </p>
            <Button
              label="Download current draft"
              clickAction={() => {
                const url = URL.createObjectURL(
                  new Blob([state.source], {
                    type: "text/markdown;charset=utf-8",
                  }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = `${record.id}-draft.md`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            />
          </>
        )}
        <AuthReentry
          href={editorialReturnPath(location.pathname + location.search)}
        />
      </VStack>
    );
  if (!state || !snapshot)
    return (
      <VStack gap={3} className="editor-workspace writing-workspace">
        <EditorActionBar back={back} title={barTitle} isTitleHidden={titled} />
        {error ? (
          <RecoveryBanner
            title={error}
            onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
          />
        ) : (
          <AdminSkeleton
            fields={editorialFields(record)}
            announce={!loadingOwned}
          />
        )}
      </VStack>
    );
  const draft = readDraftFields(record, state.source, parsedSource);
  const { fields, errors: fieldErrors, parseable } = draft;
  // Missing fields are normal while starting a draft. Validate after leaving
  // that field, while retaining immediate feedback for malformed values.
  const inlineFieldError = (key: string) => {
    const message = fieldErrors.get(key);
    return message === requiredField && !askedFields.has(key)
      ? undefined
      : message;
  };
  const downloadSource = (source?: string, name = `${record.id}-draft.md`) => {
    if (protectedSessionIsLocked() || sessionLocked.current || !session.current)
      return;
    if (source === undefined) {
      session.handOver();
      source = session.current.source;
    }
    if (protectedSessionIsLocked() || sessionLocked.current) return;
    const url = URL.createObjectURL(
      new Blob([source], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const refusedSave = saveRefused(state.saveFailureCode);
  const canPreview = (source: string) => {
    try {
      return validateEditorialSource(record, previewableSource(record, source))
        .success;
    } catch {
      return false;
    }
  };
  const refreshPreview = async () => {
    if (!previewSupported || snapshot.draft?.discardedAt) return;
    const request = ++previewRequest.current;
    const navigation = navigationGeneration.current;
    setPreviewLoading(true);
    try {
      session.handOver();
      const currentSource = session.current;
      if (
        currentSource?.revision === 0 &&
        currentSource.source === snapshot.base.source &&
        snapshot.base.publicationId
      ) {
        if (canPreview(currentSource.source)) {
          setError("");
          setPreviewRevision(0);
        } else setPreviewRevision(null);
        return;
      }
      await session.ensureDraft();
      if (
        request !== previewRequest.current ||
        navigation !== navigationGeneration.current
      )
        return;
      const current = session.current;
      if (!current) return;
      if (
        current.status === "saved" &&
        current.revision > 0 &&
        canPreview(current.source)
      ) {
        setError("");
        setPreviewRevision(current.revision);
      } else if (!canPreview(current.source)) setPreviewRevision(null);
      // Otherwise the save banner already says why nothing was saved.
    } catch {
      if (
        request === previewRequest.current &&
        navigation === navigationGeneration.current
      )
        setPreviewRevision(null);
    } finally {
      if (request === previewRequest.current) setPreviewLoading(false);
    }
  };
  const loadHistory = async (beforeRevision?: number) => {
    historyRetryCursor.current = beforeRevision;
    const request = ++historyRequest.current;
    const navigation = navigationGeneration.current;
    setHistoryLoading(true);
    setHistoryError(false);
    try {
      await session.save();
      const data = await getJson<
        Pick<Snapshot, "history" | "nextBeforeRevision">
      >(
        `${endpoint("history")}${beforeRevision === undefined ? "" : `&beforeRevision=${beforeRevision}`}`,
      );
      if (
        request !== historyRequest.current ||
        navigation !== navigationGeneration.current
      )
        return;
      setSnapshot((previous) =>
        previous
          ? {
              ...previous,
              history:
                beforeRevision === undefined
                  ? data.history
                  : [
                      ...previous.history,
                      ...data.history.filter(
                        (revision) =>
                          !previous.history.some(
                            (existing) =>
                              existing.revision === revision.revision,
                          ),
                      ),
                    ],
              nextBeforeRevision: data.nextBeforeRevision,
            }
          : previous,
      );
    } catch {
      if (
        request === historyRequest.current &&
        navigation === navigationGeneration.current
      )
        setHistoryError(true);
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  };
  workspaceActions.current = {
    preview: refreshPreview,
    history: () => loadHistory(),
  };
  const discarded = Boolean(snapshot.draft?.discardedAt);
  // What readers see follows the website's version, not the private draft. A
  // publication that just went through counts before the page is read again.
  const activated =
    publication?.publicationId &&
    !publication.superseded &&
    publication.publicationId !== snapshot.base.publicationId
      ? publication
      : null;
  const everPublished = Boolean(activated ?? snapshot.base.publicationId);
  const isLive = activated
    ? activated.action !== "unpublish"
    : everPublished && sourceIsPublic(record, snapshot.base.source);
  const matchesSite = activated
    ? activated.revision === state.revision && state.status === "saved"
    : state.source === snapshot.base.source;
  const site = !everPublished
    ? "never"
    : !isLive
      ? "hidden"
      : matchesSite && !bodyDirty
        ? "current"
        : "older";
  const publishingOff = localPreview || snapshot.publishing !== "ready";
  const noun =
    record.kind === "work"
      ? "project"
      : record.kind === "writing"
        ? "article"
        : "page";
  /** Where the piece is, or where publishing will put it. */
  const sitePath = (address: string) =>
    record.kind === "page"
      ? record.id === "home"
        ? "/"
        : `/${record.id}`
      : `/${record.kind}/${address}`;
  const siteHref = isLive
    ? publicUrl?.(
        sitePath(
          canUnpublish(record) && !matchesSite
            ? recordAddresses(record, snapshot.base.source).address
            : draft.destinationId,
        ),
      )
    : undefined;
  const done = (body: string, undo?: () => void) =>
    void toast({
      body,
      uniqueID: "editor",
      autoHideDuration: undo || siteHref ? UNDO_MS : undefined,
      endContent: undo && <Button label="Undo" size="sm" onClick={undo} />,
    });
  /** Undo a replacement, unless the author has written on top of it. */
  const putBack = (before: string, replacement: string, elsewhere: string) => {
    session.handOver();
    if (session.current?.source !== replacement) {
      warn(`You’ve written since then. ${elsewhere}`);
      return;
    }
    session.replaceBuffers();
    session.edit(before);
    done("Your text is back");
  };
  /** Swap the whole text, and offer the old one back. */
  const replaceText = (next: string, message: string) => {
    session.replaceBuffers();
    const before = session.current?.source;
    if (before === undefined || before === next) return;
    session.edit(next);
    setTab("edit");
    done(message, () =>
      putBack(before, next, "The old version is in History."),
    );
  };
  /** Take the author to what needs their attention, wherever it lives. */
  const goToField = (key: string) => {
    setAskedFields((current) => new Set([...current, key]));
    if (
      record.kind !== "page" &&
      !fieldElements.current.has(key) &&
      !["story", "technical", "media", "body"].includes(key.split(".")[0]!)
    ) {
      navigateWorkspace({ view: "edit", panel: "properties" });
      return;
    }
    requestedEditingField.current = key;
    if (tab !== "edit") setTab("edit");
    // Already there, so nothing changes view and the marks come first.
    else fieldFocusFrame.current = requestAnimationFrame(showRequestedField);
  };
  const publishNow = async () => {
    if (publishPending.current || holdForMedia()) return;
    publishPending.current = true;
    const navigation = sameView();
    setPublishing(true);
    setPublishIssues([]);
    setPublishFailure(null);
    try {
      session.handOver();
      await publisher.publish();
      const href = publicUrl?.(sitePath(draft.destinationId));
      void toast({
        body: isLive ? "The website is up to date" : "Published",
        uniqueID: "editor",
        autoHideDuration: UNDO_MS,
        endContent: href && (
          <Button
            label="View"
            size="sm"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          />
        ),
      });
      if (navigation()) setTab("edit");
    } catch (error) {
      const failure =
        error instanceof PublishError
          ? error
          : new PublishError("The website didn’t answer.");
      setPublishIssues(failure.issues);
      setPublishFailure(failure);
      // Off the sheet there is nothing on screen to say it.
      if (!navigation()) warn(failure.message);
    } finally {
      publishPending.current = false;
      setPublishing(false);
    }
  };
  const restoreStored = async (stored: Draft, keepMine: boolean) => {
    try {
      const result = await post("restore", {
        expectedRevision: stored.revision,
      });
      if (!result.draft) throw new Error("restore refused");
      announceRecordFreshness(record, result.draft, snapshot.base.source);
      setSnapshot((previous) =>
        previous ? { ...previous, draft: result.draft } : previous,
      );
      if (!keepMine) session.replaceBuffers();
      session.resolve(result.draft, keepMine);
      if (keepMine) await session.save();
      done("Restored");
    } catch {
      warn("Couldn’t restore it. Reload and try again.");
    }
  };
  const remove = async () => {
    // The latest text has to be stored first, or restoring would lose it.
    await publisher.saved();
    // Even a page that isn't live yet may have a publication on its way.
    await publisher.unpublish();
    const { revision } = await publisher.saved();
    const result = await post("discard", { expectedRevision: revision });
    if (!result.draft)
      throw new PublishError(
        "This was edited somewhere else at the same moment. Try again.",
      );
    announceRecordFreshness(record, result.draft, snapshot.base.source);
    rememberDeleted({ record, revision: result.draft.revision });
    commitAdminNavigation(back.href);
  };
  /** Another private piece with this one's text, opened to be changed. */
  const duplicate = async (original: UnpublishableRecord) => {
    if (holdForMedia()) return;
    setWorking(true);
    try {
      // This one's own text has to be stored before leaving it.
      const { source } = await publisher.saved();
      const copy = await copyRecord(
        original,
        source,
        async (record, source, title) => {
          const key = JSON.stringify([record.id, source]);
          const requestId =
            copyRequests.current.get(key) ?? crypto.randomUUID();
          copyRequests.current.set(key, requestId);
          const response = await postRequest(
            "create",
            {
              title,
              source,
              expectedRevision: 0,
              requestId,
            },
            undefined,
            recordQuery(record),
          );
          if (response.status === 409) {
            discardBody(response);
            return false;
          }
          const { draft } = (await response.json()) as { draft?: Draft };
          if (!response.ok || !draft) throw new Error("copy refused");
          dispatchEditorialRecordCreated({
            record,
            title,
            summary:
              editorialRecordSummary(
                record,
                parseEditorialSource(source).data as Record<string, unknown>,
              ) ?? "",
            revision: draft.revision,
            updatedAt: new Date(draft.updatedAt).toISOString(),
          });
          return true;
        },
      );
      commitAdminNavigation(`/content/${recordCollection(copy)}/${copy.id}`);
    } catch (error) {
      warn(
        error instanceof PublishError
          ? error.message
          : "Couldn’t duplicate it. Try again.",
      );
    } finally {
      setWorking(false);
    }
  };
  const confirmations: Record<
    Confirmation,
    {
      title: string;
      description: string;
      action: string;
      run: () => void | Promise<void>;
    }
  > = {
    unpublish: {
      title: "Take this off the website?",
      description: `Nobody can open this ${noun} until you publish it again. Your text stays here.`,
      action: "Unpublish",
      run: async () => {
        await publisher.unpublish();
        done("Off the website");
      },
    },
    discard: {
      title: "Discard your edits?",
      description: "This goes back to the version that’s on the website.",
      action: "Discard",
      run: () => replaceText(snapshot.base.source, "Edits discarded"),
    },
    clear: {
      title: "Clear everything under the title?",
      description: isLive
        ? "The title and address stay. The website doesn’t change until you update it."
        : "The title and address stay.",
      action: "Clear",
      run: () => {
        if (canUnpublish(record) && session.current)
          replaceText(clearedSource(record, session.current.source), "Cleared");
      },
    },
    delete: {
      title: `Delete this ${noun}?`,
      description: isLive
        ? "It comes off the website now. You can restore it later from Deleted."
        : "You can restore it later from Deleted.",
      action: "Delete",
      run: remove,
    },
  };
  const confirmation = confirming && confirmations[confirming];
  const runConfirmed = async () => {
    if (!confirmation || working) return;
    setWorking(true);
    try {
      await confirmation.run();
    } catch (error) {
      const reason =
        error instanceof PublishError
          ? error.message
          : "The server didn’t answer. Try again.";
      warn(confirming === "delete" ? `Nothing was deleted. ${reason}` : reason);
    } finally {
      setWorking(false);
      setConfirming(null);
    }
  };
  const ask = (next: Confirmation) => {
    if (holdForMedia()) return;
    session.handOver();
    setConfirming(next);
  };
  /** What the website needs before this can go live, each a way to its field. */
  const publishFixes = (): PublishFix[] => {
    if (!parseable)
      return [
        {
          key: "source",
          label: "Fix the Markdown",
          onClick: () => setTab("source"),
        },
      ];
    const source = visibleSource(record, state.source);
    const parsed = parseEditorialSource(source);
    const ready = readDraftFields(record, source, parsed);
    // Publishing leaves these out, so nothing in them needs fixing.
    if (record.kind === "work")
      for (const path of emptyProjectParts(ready.metadata))
        for (const key of ready.errors.keys())
          if (`${key}.`.startsWith(`${path.join(".")}.`))
            ready.errors.delete(key);
    const missing = new Set(publicationGaps(record, parsed.data));
    const label = (key: string) =>
      record.kind === "work" && key === "status"
        ? "project status"
        : (
            ready.fields.find((field) => fieldKey(field) === key)?.label ??
            publicationIssueField(key)
          ).toLowerCase();
    for (const [key, message] of ready.errors)
      if (
        message === requiredField ||
        parsed.document.getIn(key.split(".")) === undefined
      )
        missing.add(key);
    return [
      ...[...missing].map((key) => ({
        key,
        label: `Add ${label(key)}`,
        onClick: () => goToField(key),
      })),
      ...[...ready.errors.keys()]
        .filter((key) => !missing.has(key))
        .map((key) => ({
          key,
          label: `Check ${label(key)}`,
          onClick: () => goToField(key),
        })),
      ...publishIssues.map((issue, index) => {
        const other = issue.record;
        const elsewhere =
          other && (other.kind !== record.kind || other.id !== record.id);
        return {
          key: `issue-${index}`,
          label: publicationIssueMessage(issue),
          ...(elsewhere
            ? {
                href: `/content/${recordCollection(other) ?? `${other.id}Page`}/${encodeURIComponent(other.id)}`,
              }
            : { onClick: () => goToField(issue.field) }),
        };
      }),
    ];
  };
  const stuckHere =
    publicationStuck(publication) &&
    publication.revision === state.revision &&
    state.status === "saved"
      ? publicationProblem(publication.blocked)
      : null;
  const publishProblem = publishingOff
    ? { message: "Publishing is turned off here.", retry: null }
    : (publishFailure ??
      (stuckHere && {
        message: stuckHere.message,
        retry: stuckHere.retry ? "Try again" : null,
      }));
  const isPublishing =
    publishing ||
    (publicationStage(publication) === "publishing" &&
      !publicationStuck(publication));
  /** Return in a title moves to the next field's own input. */
  const focusAfterTitle = () => {
    for (const field of fields.slice(1)) {
      const target = fieldElements.current
        .get(fieldKey(field))
        ?.querySelector<HTMLElement>(
          'input, textarea, [contenteditable="true"]',
        );
      if (target) {
        target.focus();
        return;
      }
    }
  };
  const onProjectSectionEdit = (edit: ProjectSectionEdit) => {
    if (mediaPending.current || discarded) return;
    session.handOver();
    const before = session.current?.source;
    if (before === undefined) return;
    session.edit((source) => editProjectSections(source, edit));
    const after = session.current!.source;
    if (after === before) return;
    if (edit.type === "remove" || edit.type === "remove-paragraph")
      done(
        edit.type === "remove-paragraph"
          ? "Paragraph removed"
          : edit.kind === "roadmap"
            ? "Roadmap item removed"
            : "Section removed",
        () => putBack(before, after, "The old version is in History."),
      );
    focusAdded(addedProjectPart(before, edit));
  };
  /** Writing continues in the part that was just added. */
  const focusAdded = (added: string | null) => {
    if (added)
      requestAnimationFrame(() =>
        (document.getElementById(added) ?? fieldElements.current.get(added))
          ?.querySelector<HTMLElement>(
            'input, textarea, [contenteditable="true"]',
          )
          ?.focus(),
      );
  };
  const onStepEdit = (edit: WorkflowStepEdit) => {
    if (discarded) return;
    session.handOver();
    const before = session.current?.source;
    if (before === undefined) return;
    session.edit((source) => editWorkflowSteps(source, edit));
    const after = session.current!.source;
    if (after === before) return;
    if (edit.type === "remove")
      done("Step removed", () =>
        putBack(before, after, "The old version is in History."),
      );
    if (edit.type === "add") {
      const last = workflowSteps(parseEditorialSource(after).data).length - 1;
      focusAdded(`workflow.steps.${last}.label`);
    }
  };
  const menu: EditorMenuSection[] = [
    siteHref
      ? [
          {
            label: "View on site",
            onClick: () =>
              window.open(siteHref, "_blank", "noopener,noreferrer"),
          },
        ]
      : [],
    [
      ...(canUnpublish(record) && parseable && !discarded
        ? [
            {
              label: "Duplicate",
              isDisabled: working || uploadPending,
              onClick: () => void duplicate(record),
            },
          ]
        : []),
      ...(tab === "source"
        ? []
        : [{ label: "Edit as Markdown", onClick: () => setTab("source") }]),
      { label: "Download a copy", onClick: () => downloadSource() },
      {
        label: "Import a file",
        isDisabled: uploadPending || importing || discarded,
        onClick: () => importInput.current?.click(),
      },
      ...(localPreview
        ? [
            {
              label: "Open production editor",
              onClick: () => {
                window.open(
                  `https://admin.anipotts.com/content/${recordCollection(record) ?? `${record.id}Page`}/${record.id}`,
                  "_blank",
                  "noopener,noreferrer",
                );
              },
            },
          ]
        : []),
    ],
  ];
  if (!discarded) {
    const removals: EditorMenuSection = [];
    const removable = canUnpublish(record);
    if (removable && isLive && !publishingOff)
      removals.push({ label: "Unpublish", onClick: () => ask("unpublish") });
    if (isLive && !activated && !matchesSite)
      removals.push({ label: "Discard edits", onClick: () => ask("discard") });
    if (removable && parseable)
      removals.push({ label: "Clear", onClick: () => ask("clear") });
    // Taking it down is part of deleting something live.
    if (removable && !(isLive && publishingOff))
      removals.push({ label: "Delete", onClick: () => ask("delete") });
    menu.push(removals);
  }
  const addressField = canUnpublish(record) && (
    <RecordAddress
      record={record}
      source={state.source}
      address={draft.destinationId}
      publishedSource={everPublished ? snapshot.base.source : undefined}
      disabled={discarded}
      error={fieldErrors.get("slug")}
      publicUrl={siteHref}
      onChange={(source) => session.edit(source)}
    />
  );
  const inView = tab === "preview" || tab === "source";
  const bar = (
    <EditorActionBar
      back={back}
      view={
        inView
          ? {
              label: tab === "preview" ? "Preview" : "Markdown",
              backLabel: "Back to editing",
              onBack: () => setTab("edit"),
            }
          : undefined
      }
      title={barTitle}
      isTitleHidden={titled}
      status={recordStatus(state, {
        deleted: discarded,
        buffered: bodyDirty,
        publication,
        site,
      })}
      preview={
        previewSupported
          ? {
              isPressed: tab === "preview",
              isDisabled: discarded,
              onChange: (pressed) => {
                if (!pressed) {
                  setTab("edit");
                  return;
                }
                session.handOver();
                const source = session.current?.source;
                if (source && canPreview(source)) {
                  setTab("preview");
                  return;
                }
                const [first] = fieldErrors.keys();
                warn("Finish the marked field first.");
                if (first) goToField(first);
                else setTab("source");
              },
            }
          : undefined
      }
      publish={{
        label: isLive ? "Update" : "Publish",
        isDisabled: discarded,
        onClick: () => setTab(tab === "publish" ? "edit" : "publish"),
      }}
      properties={
        record.kind !== "page"
          ? {
              isPressed: panel === "properties",
              onClick: () =>
                openPanel(panel === "properties" ? null : "properties"),
            }
          : undefined
      }
      history={{
        isPressed: panel === "history",
        onClick: () => openPanel(panel === "history" ? null : "history"),
      }}
      menu={menu}
    />
  );
  const showFields = tab === "edit" || tab === "publish";
  const isHome = record.kind === "page" && record.id === "home";
  return (
    <VStack
      gap={3}
      className="editor-workspace writing-workspace"
      // Review is a sheet over the editor, so the page keeps the edit layout.
      data-editor-view={tab === "publish" ? "edit" : tab}
    >
      {bar}
      <AlertDialog
        isOpen={confirmation !== null}
        onOpenChange={(open) => {
          if (!open && !working) setConfirming(null);
        }}
        title={confirmation?.title ?? ""}
        description={confirmation?.description ?? ""}
        actionLabel={confirmation?.action ?? ""}
        isActionLoading={working}
        onAction={() => void runConfirmed()}
      />
      <datalist id={SITE_LINKS}>
        {siteLinks.map(({ href, title }) => (
          <option key={href} value={href} label={title} />
        ))}
      </datalist>
      <HStack
        className="record-workspace-layout"
        data-record-workspace
        gap={6}
        vAlign="start"
      >
        <VStack className="record-workspace-main" gap={5}>
          {discarded && snapshot.draft ? (
            <Banner
              status="info"
              title={`This ${noun} is deleted`}
              endContent={
                <Button
                  label="Restore"
                  size="sm"
                  clickAction={() => restoreStored(snapshot.draft!, false)}
                />
              }
            />
          ) : storedDraft && storedDraft.discardedAt !== null ? (
            <Banner
              role="alert"
              status="warning"
              title="This was deleted somewhere else"
              description="Your edits are still here."
              endContent={
                <Button
                  label="Restore with my edits"
                  size="sm"
                  clickAction={() => restoreStored(storedDraft, true)}
                />
              }
            />
          ) : storedDraft && storedDraft.source !== state.source ? (
            <VStack gap={3}>
              <Banner
                role="alert"
                status="warning"
                title="This was also edited somewhere else"
                description="Pick the version to keep."
                endContent={
                  <HStack gap={2} wrap="wrap">
                    <Button
                      label="Keep mine"
                      size="sm"
                      clickAction={async () => {
                        session.handOver();
                        session.resolve(storedDraft, true);
                        await session.save();
                      }}
                    />
                    <Button
                      label="Use the other one"
                      size="sm"
                      onClick={() => {
                        session.replaceBuffers();
                        const mine = session.current!.source;
                        session.resolve(storedDraft, false);
                        done("Using the other version", () =>
                          putBack(
                            mine,
                            storedDraft.source,
                            "Your new text stays.",
                          ),
                        );
                      }}
                    />
                  </HStack>
                }
              />
              <Text weight="semibold">What’s different in yours</Text>
              <WhatChanged
                changes={recordChanges(
                  record,
                  storedDraft.source,
                  state.source,
                )}
              />
            </VStack>
          ) : unconfirmed && compared.status === "load-failed" ? (
            <RecoveryBanner
              title="Not saved yet"
              description="Couldn’t check your last save. Your edits are still here."
              onRetry={compareSavedDraft}
            />
          ) : refusedSave ? (
            <RecoveryBanner
              title="Not saved"
              description={refusedSaveMessage(state.saveFailureCode)}
              actionLabel="Download a copy"
              onRetry={() => downloadSource()}
            />
          ) : null}
          {tab === "preview" &&
            previewSupported &&
            (previewRevision !== null ? (
              <SavedArticlePreview
                title={`${record.id} draft preview`}
                src={`/preview/${record.kind === "page" && record.id === "home" ? "home" : "record"}?${query}&revision=${previewRevision}${previewRevision === 0 ? `&baseline=${encodeURIComponent(snapshot.base.sourceSha256)}` : ""}`}
              />
            ) : previewLoading ? (
              <AdminSkeleton kind="preview" />
            ) : (
              <StateNotice
                kind="error"
                title="Preview unavailable"
                action={
                  <Button label="Retry preview" clickAction={refreshPreview} />
                }
              />
            ))}
          {/* Text and photos on their way in outlive a look at the preview. */}
          {(showFields || record.kind !== "page") && (
            <VStack
              gap={0}
              className={isHome ? "editor-outlined" : undefined}
              hidden={!showFields}
              style={!showFields ? { display: "none" } : undefined}
              onFocusCapture={(event) => {
                const target = event.target as HTMLElement;
                if (target.matches('textarea, input, [contenteditable="true"]'))
                  lastEditingFocus.current = target;
              }}
            >
              <DraftFields
                record={record}
                draft={draft}
                source={state.source}
                disabled={discarded}
                uploading={uploadPending}
                replacement={replacement}
                buffers={session.buffers}
                images={editorialImages}
                fieldError={inlineFieldError}
                homepageWritingOptions={homepageWritingOptions}
                projectOptions={projectOptions}
                onEdit={(change) => session.edit(change)}
                onTyped={() => session.typed()}
                onField={(key, element) => {
                  if (element) fieldElements.current.set(key, element);
                  else fieldElements.current.delete(key);
                }}
                onDraftTitle={(value) => {
                  if (!titled || sessionLocked.current) return;
                  setBarTitle(value || untitled);
                  onTitleChange?.(value);
                  document.title = `${value || untitled} | Admin`;
                }}
                onTitleEnter={focusAfterTitle}
                onSectionEdit={onProjectSectionEdit}
                onStepEdit={onStepEdit}
                onMediaEdit={(edit) => {
                  if (!mediaAuthorized.current || discarded) return;
                  try {
                    session.edit((source) => editProjectMedia(source, edit));
                  } catch {
                    warn("That section changed. Add the image again.");
                  }
                }}
                onImageEdit={(change) => {
                  if (mediaAuthorized.current && !discarded)
                    session.edit(change);
                }}
                onMediaPending={(slot, pending) => {
                  if (pending) pendingMediaSlots.current.add(slot);
                  else pendingMediaSlots.current.delete(slot);
                  const anyPending = pendingMediaSlots.current.size > 0;
                  mediaPending.current = anyPending;
                  setUploadPending(anyPending);
                }}
                onEditSource={() => setTab("source")}
              />
            </VStack>
          )}
          <input
            ref={importInput}
            type="file"
            hidden
            accept=".md,text/markdown,text/plain"
            aria-label="Import draft"
            disabled={discarded}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.size > 512 * 1024) {
                warn("Choose a Markdown file smaller than 512 KB.");
                return;
              }
              setImporting(true);
              try {
                const source = await file.text();
                if (!validateEditorialSource(record, source).success)
                  throw new Error("other record");
                replaceText(source, "Imported");
              } catch {
                warn(
                  `That file isn’t a copy of this ${noun}. Nothing changed.`,
                );
              } finally {
                setImporting(false);
              }
            }}
          />
          {sourceRequested.current && (
            <div hidden={tab !== "source"}>
              <EditorToolBoundary>
                <Suspense
                  fallback={<Text role="status">Loading source editor…</Text>}
                >
                  <SourceEditor
                    source={state.source}
                    onChange={(source) => {
                      session.edit(source);
                    }}
                    hidden={tab !== "source"}
                    readOnly={discarded}
                  />
                </Suspense>
              </EditorToolBoundary>
            </div>
          )}
          {!parseable && tab !== "source" && (
            <Banner
              role="alert"
              status="warning"
              title="The Markdown has a mistake in it"
              endContent={
                <Button
                  label="Fix it"
                  size="sm"
                  onClick={() => setTab("source")}
                />
              }
            />
          )}
        </VStack>
        {panel && (
          <RecordPanel
            title={panel === "properties" ? "Properties" : "History"}
            onClose={() => openPanel(null)}
          >
            {panel === "properties" && !parseable && (
              <Text>Fix the Markdown first. Properties are part of it.</Text>
            )}
            {panel === "properties" &&
              record.kind === "writing" &&
              parseable && (
                <ArticleSettings
                  disclosure={false}
                  errors={fieldErrors}
                  source={state.source}
                  address={addressField}
                  disabled={discarded}
                  onChange={(source) => {
                    session.edit(source);
                  }}
                />
              )}
            {panel === "properties" && record.kind === "work" && parseable && (
              <ProjectSettings
                source={state.source}
                errors={fieldErrors}
                disabled={discarded}
                resetGeneration={replacement}
                address={addressField}
                onChange={(source) => {
                  session.edit(source);
                }}
              />
            )}
            {panel === "history" && (
              <RecordHistory
                record={record}
                history={snapshot.history}
                hasOlder={snapshot.nextBeforeRevision != null}
                currentSource={state.source}
                liveSource={isLive ? snapshot.base.source : undefined}
                isLoading={historyLoading}
                hasFailed={historyError}
                isDisabled={discarded}
                onRestore={(revision) =>
                  replaceText(
                    everPublished
                      ? forwardedSource(
                          record,
                          revision.source,
                          snapshot.base.source,
                        )
                      : revision.source,
                    "Earlier version restored",
                  )
                }
                onOlder={() =>
                  void loadHistory(snapshot.nextBeforeRevision ?? undefined)
                }
                onRetry={() => void loadHistory(historyRetryCursor.current)}
              />
            )}
          </RecordPanel>
        )}
        {tab === "publish" && (
          <RecordPanel
            title={
              site === "current" ? "Published" : isLive ? "Update" : "Publish"
            }
            height="hug"
            onClose={() => setTab("edit")}
          >
            <PublishSheet
              title={barTitle}
              address={`anipotts.com${sitePath(draft.destinationId)}`}
              fixes={publishFixes()}
              changes={publishChanges}
              isCurrent={site === "current"}
              isLive={isLive}
              isPublishing={isPublishing}
              isUnavailable={publishingOff}
              problem={publishProblem}
              onPublish={() => void publishNow()}
              onPreview={previewSupported ? () => setTab("preview") : undefined}
              siteHref={siteHref}
            />
          </RecordPanel>
        )}
      </HStack>
    </VStack>
  );
}
