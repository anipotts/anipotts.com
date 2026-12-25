import { COMPACT_MAX_WIDTH } from "../../lib/admin-sidebar";
import type { EncryptedBrowserRecovery } from "../../lib/encrypted-browser-recovery";
import { recoverySession } from "../../lib/browser-recovery-session";
import { projectRecordIdentity } from "../../lib/project-media";
import { AuthReentry } from "./AuthReentry";
import { editorialReturnPath } from "../../lib/editorial-return-path";
import {
  AdminRequestError,
  protectedSessionIsLocked,
  watchProtectedSession,
} from "../../lib/protected-admin-json";
import { EditorToolBoundary } from "./EditorToolBoundary";
import { AutoSizeTextArea } from "./AutoSizeTextArea";
import {
  adminNavigationEvent,
  commitAdminNavigation,
} from "../../lib/editorial-navigation";
import { editorialRecordSummary } from "../../lib/editorial-record-summary";
import { recordCollection } from "../../lib/editorial-collections";
import { dispatchEditorialRecordSaved } from "../../lib/editorial-inventory-events";
import { RecordPanel } from "./RecordPanel";
import { PublishingReviewPanel } from "../workspace/Workspace";
import {
  verifiedPublication,
  reconcilePublishedBaseline,
} from "../../lib/published-baseline";
import {
  readRecordWorkspaceState,
  recordWorkspaceUrl,
  type RecordWorkspaceState,
  type RecordPanel as PanelName,
} from "../../lib/record-workspace-state";
import {
  captureReviewedDraft,
  matchesReviewedDraft,
  type ReviewedDraft,
} from "../../lib/reviewed-draft";
import { DocumentTitle } from "./DocumentTitle";
import {
  encryptedDraftRecovery,
  recoveryKey,
  recoveryLogoutKey,
} from "../../lib/draft-recovery";
import { ArticleBody } from "./ArticleBody";
import { SavedArticlePreview } from "./SavedArticlePreview";
import { SaveScheduler } from "../../lib/save-scheduler";
import { structuredReviewChanges } from "../../lib/structured-review";
import { writingReviewChanges } from "../../lib/writing-review";
import { HomepageWritingSelection } from "./HomepageWritingSelection";
import { ProjectSections, ProjectFieldControls } from "./ProjectSections";
import {
  editProjectSections,
  type ProjectSectionEdit,
} from "../../lib/project-sections";
import { siteConfig } from "@anipotts/content/public/site";
import { ProjectMedia } from "./ProjectMedia";
import { editProjectMedia } from "../../lib/project-media";
import { ProjectSettings } from "./ProjectSettings";
import { ArticleSettings } from "./ArticleSettings";
import React, {
  useEffect,
  useMemo,
  useId,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { TextInput } from "./WritingControls";
import { saveStatusFromController } from "./SaveStatus";
import {
  ArrowCounterClockwiseIcon,
  DownloadSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { Banner } from "./WritingControls";
import { IconButton } from "./WritingControls";
import { EditorActionBar } from "./EditorActionBar";
import { DataTable, RelativeTime, StateNotice } from "../workspace/Workspace";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { useToast } from "@astryxdesign/core/Toast";
import {
  AdminSkeleton,
  RecoveryBanner,
  useEditorLoading,
} from "./AdminFeedback";
import {
  BrowserRecoveryNotice,
  downloadBrowserRecovery,
} from "./BrowserRecoveryNotice";
import {
  type RecoveryProblem,
  type RecoveryRead,
} from "../../lib/browser-recovery";
import type { RecoverySnapshot } from "../../lib/home-autosave";
import { RecoveryEncryptionError } from "../../lib/browser-recovery-encryption";
import { RichTextField } from "./RichTextField";
import { editableHomeSummary } from "../../lib/rich-text";
import { editorialFields } from "../../lib/editorial-fields";
import { ReviewChanges } from "./ReviewChanges";
import {
  PublicationProgress,
  publicationProgress,
} from "./PublicationProgress";
import { PublicationIssues } from "./PublicationIssues";
import {
  publicationIssues,
  publicationRefusal,
} from "../../lib/publication-diagnostics";
import type { SnapshotIssue } from "@anipotts/content/editorial/snapshot";
import { TextArea, Button } from "./WritingControls";
import {
  parseEditorialSource,
  setEditorialField,
  validateEditorialSource,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import {
  HomeAutosave,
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
import { prepareWritingPublication } from "../../lib/writing-publication-source";
import { publicationSourceHash } from "@anipotts/content/editorial/publication-contract";
import {
  canUnpublish,
  sourceIsPublic,
  unpublishedSource,
} from "../../lib/editorial-visibility";

type VisiblePublication = DirectPublicationStatus;

type Snapshot = {
  recoveryScope?: string;
  base: HomeBase;
  draft: Draft | null;
  history: Draft[];
  nextBeforeRevision?: number | null;
  publishing: "ready" | "not_configured";
  publication: VisiblePublication | null;
};

const mediaHoldMessage =
  "Finish uploading or close the image crop before leaving this editor.";

const savedDraftNotFound = {
  title: "Saved draft not found",
  description:
    "The saved draft this edit was based on is no longer available. Your edits are retained.",
};

/**
 * A refused save cannot be retried, so its copy never asks the author to save.
 * The remaining invalid_draft_request causes are server-side, so editing does
 * not help. Reloading reopens the saved draft and browser recovery brings the
 * edits back for review, which is only true while recovery is working.
 */
const SourceEditor = lazy(() => import("./SourceEditor"));

/** An editorial read's JSON; a refused response throws. */
async function getJson<T>(url: string): Promise<T> {
  const response = await editorialAdminJson(url, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    discardBody(response);
    throw new Error("read refused");
  }
  return response.json();
}

function refusedSaveCopy(
  code: SaveState["saveFailureCode"],
  { leaving, recoverable }: { leaving: boolean; recoverable: boolean },
) {
  if (code === "source_too_large")
    return {
      title: "Draft is too large to save",
      description: leaving
        ? "Your latest edits are not saved because drafts are limited to 512 KB. Download a copy before leaving, or shorten the draft to resume saving."
        : "Saving stopped because drafts are limited to 512 KB. Download a copy, then shorten the draft to resume saving.",
    };
  const kept = recoverable ? " Your edits are kept on this device." : "";
  return {
    title: "Server refused this save",
    description: leaving
      ? `Your latest edits are not saved.${kept} Download a copy before leaving this draft.`
      : recoverable
        ? `Saving stopped.${kept} Download a copy, then reload to reopen the saved draft with your edits ready to review.`
        : "Saving stopped. Download a copy before you reload to reopen the saved draft.",
  };
}

/**
 * Save now is hidden while a conflict or unconfirmed save needs an explicit
 * choice, so a held leave names the actions the author still has.
 */
function heldLeaveCopy(current: SaveState | undefined, compared: boolean) {
  if (
    current?.conflict ||
    (saveNeedsComparison(current?.saveFailureCode) && compared)
  )
    return "Your latest edits are not saved. Choose which version to keep, or download a copy before leaving this draft.";
  if (saveNeedsComparison(current?.saveFailureCode))
    return "Your latest edits are not saved. Compare the saved draft and choose a version, or download a copy before leaving this draft.";
  return "Your latest edits are still here. Save them before leaving this draft.";
}

/** Tell the library, and through the inventory relay the other open tabs,
 * what an acknowledged draft now says. A row refresh never interrupts the
 * editor, so unreadable metadata is skipped. */
function announceRecordFreshness(
  record: EditorialRecord,
  draft: { source: string; revision: number; updatedAt: number | string },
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
      title: metadata.title,
      summary: editorialRecordSummary(record, metadata) ?? "",
      ...(record.kind === "work"
        ? { projectIdentity: projectRecordIdentity(metadata) }
        : {}),
      revision: draft.revision,
      updatedAt: new Date(draft.updatedAt).toISOString(),
      changesPending: bufferedChanges || draft.source !== baseSource,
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
  back = { href: "/content/pages", label: "Back to Pages" },
  publicUrl,
  autoFocus = false,
  legacyRecovery = false,
}: {
  /** Just created: writing continues in the field after the title. */
  autoFocus?: boolean;
  legacyRecovery?: boolean;
  record: EditorialRecord;
  pageTitle?: string;
  homepageWritingOptions?: { slug: string; title: string; status: string }[];
  localPreview?: boolean;
  onTitleChange?: (title: string) => void;
  onReady?: () => void;
  /** The editor bar's way back, usually the library the record came from. */
  back?: { href: string; label: string };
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
  const reviewHeadingId = useId();
  const toast = useToast();
  const sessionLocked = useRef(false);
  const [locked, setLocked] = useState(false);
  const heldUnsaved = useRef<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [historyError, setHistoryError] = useState(false);
  const [comparedRevision, setComparedRevision] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const query = new URLSearchParams(record).toString();
  const endpoint = (action: string) => `/api/editorial/${action}?${query}`;
  const [state, setState] = useState<SaveState | null>(null);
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
  const [preflightIssues, setPreflightIssues] = useState<SnapshotIssue[]>([]);
  useEffect(() => {
    setPreflightIssues([]);
  }, [record.kind, record.id, state?.source]);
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
    review: () => Promise<void>;
    history: () => Promise<void>;
  } | null>(null);
  const autoFocused = useRef(!autoFocus);
  const workspaceNavigate = useRef<
    (next: RecordWorkspaceState, write: "push" | "replace" | null) => void
  >(() => {});
  const editScroll = useRef(0);
  const lastEditingFocus = useRef<HTMLElement | null>(null);
  const previousTab = useRef("edit");
  const fieldElements = useRef(new Map<string, HTMLElement>());
  const [visitedFields, setVisitedFields] = useState<Set<string>>(
    () => new Set(),
  );
  const requestedEditingField = useRef<string | null>(null);
  const fieldFocusFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (fieldFocusFrame.current !== null)
        cancelAnimationFrame(fieldFocusFrame.current);
    },
    [],
  );
  useEffect(() => {
    if (tab === "edit" && previousTab.current !== "edit") {
      const frame = requestAnimationFrame(() => {
        const requested = requestedEditingField.current;
        requestedEditingField.current = null;
        const target = requested
          ? fieldElements.current
              .get(requested)
              ?.querySelector<HTMLElement>(
                'input, textarea, [contenteditable="true"]',
              )
          : null;
        if (target) {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: "center", behavior: "instant" });
          return;
        }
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
  const [uploadPending, setUploadPending] = useState(false);
  const holdForMedia = () => {
    if (!mediaPending.current) return false;
    setError(mediaHoldMessage);
    return true;
  };
  const [reviewLoading, setReviewLoading] = useState(false);
  /** A leave attempt was held by a refused save the author cannot retry. */
  const [leaveRefused, setLeaveRefused] = useState(false);
  const leavePending = useRef(false);
  const [previewRevision, setPreviewRevision] = useState<number | null>(null);
  const recoveryWriteSequence = useRef(0);
  const editor = useRef<HomeAutosave | null>(null);
  const saveScheduler = useRef<SaveScheduler | null>(null);
  const titleFlush = useRef<(() => void) | null>(null);
  const subtitleFlush = useRef<(() => void) | null>(null);
  const bodyFlush = useRef<(() => void) | null>(null);
  const bodyDirtyRef = useRef(false);
  const [bodyDirty, setBodyDirty] = useState(false);
  const editGeneration = useRef(0);
  const [resetGeneration, setResetGeneration] = useState(0);
  const resetBuffers = () => {
    // Drain synchronously before replacement so an unmount cannot commit stale text.
    titleFlush.current?.();
    subtitleFlush.current?.();
    bodyFlush.current?.();
    bodyDirtyRef.current = false;
    setBodyDirty(false);
    setResetGeneration((value) => value + 1);
  };
  const flushLocal = () => {
    titleFlush.current?.();
    subtitleFlush.current?.();
    bodyFlush.current?.();
    bodyDirtyRef.current = false;
    setBodyDirty(false);
  };
  const flush = () => {
    titleFlush.current?.();
    subtitleFlush.current?.();
    bodyFlush.current?.();
    bodyDirtyRef.current = false;
    setBodyDirty(false);
    return editor.current!.flush();
  };
  const leaveDocument = async (href: string) => {
    if (holdForMedia()) return;
    // Loading and failed initial reads have no editable state to flush.
    if (!editor.current) {
      commitAdminNavigation(href);
      return;
    }
    if (leavePending.current) return;
    leavePending.current = true;
    const navigation = ++navigationGeneration.current;
    const edits = editGeneration.current;
    try {
      await flush();
      if (navigation !== navigationGeneration.current) return;
      if (
        editor.current?.state.status !== "saved" ||
        bodyDirtyRef.current ||
        edits !== editGeneration.current
      ) {
        const current = editor.current?.state;
        if (current?.saveFailed && saveRefused(current.saveFailureCode)) {
          // Saving cannot succeed. The refusal banner carries the one warning.
          setError("");
          setLeaveRefused(true);
        } else setError(heldLeaveCopy(current, saveComparison !== null));
        return;
      }
      commitAdminNavigation(href);
    } catch {
      if (navigation === navigationGeneration.current)
        setError("Couldn’t save before leaving. Your draft is retained.");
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
    window.addEventListener(adminNavigationEvent, requested);
    document.addEventListener("click", linked);
    return () => {
      window.removeEventListener(adminNavigationEvent, requested);
      document.removeEventListener("click", linked);
    };
  }, []);
  const ensureDraft = () => {
    titleFlush.current?.();
    subtitleFlush.current?.();
    bodyFlush.current?.();
    bodyDirtyRef.current = false;
    setBodyDirty(false);
    return editor.current!.ensureDraft();
  };
  const recoveryStorageKey = useRef<string | null>(null);
  const recoveryChannel =
    useRef<EncryptedBrowserRecovery<RecoverySnapshot> | null>(null);
  const [recoveryProblem, setRecoveryProblem] =
    useState<RecoveryProblem | null>(null);
  const [recoveryRead, setRecoveryRead] = useState<
    RecoveryRead<RecoverySnapshot>
  >({ status: "missing" });
  const recoveryAwaitingSave = useRef(false);
  const [recoveredAwaitingSave, setRecoveredAwaitingSave] = useState(false);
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
    if (
      (next.panel === "properties" && record.kind === "page") ||
      (next.panel === "publication" && !publicationRef.current)
    )
      next = { ...next, panel: null };
    if (next.view === "preview" && !previewSupported)
      next = { ...next, view: "edit" };
    navigationGeneration.current += 1;
    const previous = workspaceState.current;
    if (previous.view === "edit" && next.view !== "edit") {
      const surface =
        window.innerWidth <= COMPACT_MAX_WIDTH
          ? null
          : document.getElementById("astryx-app-shell-main");
      editScroll.current = surface?.scrollTop ?? window.scrollY;
    }
    flushLocal();
    workspaceState.current = next;
    setCurrentTab(next.view === "review" ? "publish" : next.view);
    setPanel(next.panel);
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
    // Restoring URL state is not approval to save recovered text. Preview,
    // review and history prepare a stored revision only after a user action.
    if (initialize && recoveryAwaitingSave.current) return;
    if (next.view === "preview" && (initialize || previous.view !== next.view))
      void workspaceActions.current?.preview();
    if (next.view === "review" && (initialize || previous.view !== next.view))
      void workspaceActions.current?.review();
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
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [saveComparison, setSaveComparison] = useState<{
    draft: Draft | null;
  } | null>(null);
  const [saveComparisonLoading, setSaveComparisonLoading] = useState(false);
  const [saveComparisonError, setSaveComparisonError] = useState("");
  const saveComparisonRequest = useRef(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [publication, setPublication] = useState<VisiblePublication | null>(
    null,
  );
  const publicationRef = useRef(publication);
  publicationRef.current = publication;
  const [publishing, setPublishing] = useState(false);
  const [publicationStale, setPublicationStale] = useState(false);
  const [baselineRetry, setBaselineRetry] = useState(0);
  const reconciledPublication = useRef<string | null>(null);
  const [baselineError, setBaselineError] = useState(false);
  const [reviewedDraft, setReviewedDraft] = useState<ReviewedDraft | null>(
    null,
  );
  const [reviewedBase, setReviewedBase] = useState<HomeBase | null>(null);
  const reviewRequest = useRef(0);
  const previewRequest = useRef(0);
  const historyRequest = useRef(0);
  const historyRetryCursor = useRef<number | undefined>(undefined);
  const publishPending = useRef(false);
  const [confirmingUnpublish, setConfirmingUnpublish] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  /** One identity per confirmed unpublish, so a lost response retries it. */
  const unpublishRequest = useRef<string | null>(null);
  const [comparison, setComparison] = useState<HomeBase | null>(null);
  const publishRequest = useRef<{ revision: number; id: string } | null>(null);
  /** The saved revision this tab submitted, so the row can follow it live. */
  const publishedDraft = useRef<{
    operationId: string;
    revision: number;
    source: string;
  } | null>(null);
  async function postRequest(
    action: string,
    body: unknown,
    guard?: () => boolean,
  ) {
    csrf.current ||= await readEditorialCsrf(AbortSignal.timeout(15000));
    if (sessionLocked.current) throw new Error("session locked");
    if (guard && !guard()) throw new Error("operation no longer current");
    const response = await editorialAdminJson(endpoint(action), {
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
  useEffect(() => {
    let cancelled = false;
    recoveryChannel.current?.close();
    recoveryChannel.current = null;
    recoveryStorageKey.current = null;
    recoveryAwaitingSave.current = false;
    setRecoveredAwaitingSave(false);
    setRecoveryRead({ status: "missing" });
    setRecoveryProblem(null);
    setError("");
    getJson<Snapshot>(endpoint("record"))
      .then(async (data) => {
        if (cancelled || sessionLocked.current) return;
        setSnapshot(data);
        setPublication(data.publication ?? null);
        const source = data.draft?.source ?? data.base.source;
        editor.current = new HomeAutosave(
          source,
          data.draft?.revision ?? 0,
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
          (next) => {
            if (sessionLocked.current) return;
            setState(next);
            try {
              const key = recoveryStorageKey.current;
              if (!key || !editor.current) return;
              const channel = recoveryChannel.current;
              const sequence = ++recoveryWriteSequence.current;
              if (channel)
                void channel
                  .write(
                    next.status === "saved" ? null : editor.current.recovery(),
                  )
                  .then((problem) => {
                    if (
                      cancelled ||
                      recoveryChannel.current !== channel ||
                      sequence !== recoveryWriteSequence.current ||
                      problem === "superseded"
                    )
                      return;
                    setRecoveryProblem(problem);
                    // Another tab won the write. Surface its copy alongside
                    // this tab's so the author can resolve; otherwise this tab
                    // retries the same doomed compare with nothing on screen.
                    if (problem === "changed")
                      setRecoveryRead(channel.current());
                  });
            } catch {
              setRecoveryProblem("unavailable");
            }
          },
        );
        if (legacyRecovery) {
          recoveryStorageKey.current = data.recoveryScope
            ? recoveryKey(data.recoveryScope, record)
            : null;
          try {
            const key = recoveryStorageKey.current;
            recoveryChannel.current?.close();
            const channel = key
              ? encryptedDraftRecovery(localStorage, key)
              : null;
            recoveryChannel.current = channel;
            const result = channel
              ? await channel.read()
              : { status: "unavailable" as const };
            if (
              cancelled ||
              sessionLocked.current ||
              recoveryChannel.current !== channel
            )
              return;
            setRecoveryRead(result);
            setRecoveryProblem(
              result.status === "ready" || result.status === "missing"
                ? null
                : result.status,
            );
            if (
              result.status === "ready" &&
              data.draft?.discardedAt &&
              channel
            ) {
              // The author discarded this draft. Retire the recovery candidate
              // instead of leaving it to resurface on a later reload, which would
              // bring back content that was deliberately thrown away.
              const problem = await channel.write(null);
              if (cancelled || recoveryChannel.current !== channel) return;
              setRecoveryProblem(problem);
            }
            if (result.status === "ready" && !data.draft?.discardedAt) {
              const recovered = result.value;
              if (recovered.source !== source || recovered.pending) {
                recoveryAwaitingSave.current = true;
                setRecoveredAwaitingSave(true);
                editor.current.recover(recovered);
                toast({
                  body: "Recovered your unsaved edits. Review them before saving.",
                  uniqueID: "draft-recovery",
                });
              } else if (channel) {
                // Exact acknowledged content can retire this recovery candidate,
                // while retaining legacy bytes behind a v2 acknowledgment marker.
                const problem = await channel.write(null);
                if (cancelled || recoveryChannel.current !== channel) return;
                setRecoveryProblem(problem);
              }
            }
          } catch {
            setRecoveryProblem("unavailable");
          }
        }
        setState(editor.current.state);
        onReady?.();
      })
      .catch(() => {
        if (!cancelled) setError("Couldn’t load this draft.");
      });
    return () => {
      cancelled = true;
      recoveryChannel.current?.close();
      navigationGeneration.current += 1;
    };
  }, [loadAttempt, legacyRecovery]);
  useEffect(() => {
    if (!publication || ["live", "cancelled"].includes(publication.phase))
      return;
    const job = publication;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: AbortController | null = null;
    // Poll only while the page is visible. Hiding the page stops the timer and
    // the in-flight read; showing it again waits one interval before reading.
    const schedule = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!cancelled && !active && !document.hidden)
        timer = setTimeout(() => void poll(), job.blocked ? 30000 : 4000);
    };
    async function poll() {
      timer = undefined;
      const request = new AbortController();
      active = request;
      try {
        const response = await editorialAdminJson(
          `${endpoint("publication")}&operationId=${job.id}`,
          {
            signal: AbortSignal.any([
              request.signal,
              AbortSignal.timeout(15000),
            ]),
          },
        );
        if (!response.ok) {
          discardBody(response);
          throw new Error();
        }
        const data = await response.json();
        if (!cancelled && active === request) {
          if (!data.publication) throw new Error();
          setPublicationStale(false);
          setPublication(data.publication);
        }
      } catch {
        if (!cancelled && active === request && !request.signal.aborted) {
          setPublicationStale(true);
          setPublication({ ...job });
        }
      } finally {
        if (active === request) active = null;
      }
    }
    const visibilityChanged = () => {
      if (document.hidden) {
        clearTimeout(timer);
        timer = undefined;
        active?.abort();
        active = null;
      } else if (timer === undefined) schedule();
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      active?.abort();
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [publication]);
  useEffect(() => {
    saveScheduler.current = new SaveScheduler(() => {
      if (
        !recoveryAwaitingSave.current &&
        (bodyDirtyRef.current || editor.current?.state.status === "unsaved")
      )
        void flush();
    });
    return () => saveScheduler.current?.dispose();
  }, []);
  useEffect(() => {
    if (
      !recoveryAwaitingSave.current &&
      state?.status === "unsaved" &&
      !snapshot?.draft?.discardedAt
    )
      saveScheduler.current?.changed();
  }, [state?.source, snapshot?.draft?.discardedAt]);
  const refusalShown = Boolean(
    state?.saveFailed && saveRefused(state.saveFailureCode),
  );
  useEffect(() => {
    // A later refusal starts without a held leave attempt.
    if (!refusalShown) setLeaveRefused(false);
  }, [refusalShown]);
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
  useEffect(
    () =>
      legacyRecovery
        ? recoverySession().capture(() => {
            saveScheduler.current?.dispose();
            flushLocal();
            const controller = editor.current;
            const channel = recoveryChannel.current;
            return controller && channel
              ? channel.sealFinal(controller.recovery())
              : Promise.resolve();
          })
        : undefined,
    [legacyRecovery],
  );
  useEffect(() => {
    const logout = (event: StorageEvent) => {
      // A cross-tab logout must tear down exactly what a same-tab logout does,
      // so it routes through localLogout rather than repeating a subset here.
      if (event.key === recoveryLogoutKey) localLogout();
    };
    const localLogout = (reason: unknown = "locked") => {
      // Expiry retains buffered edits without issuing a network save. Explicit
      // logout must discard them and make unmount flush callbacks inert.
      const preserveRecovery =
        typeof reason === "string" && reason !== "logout";
      if (preserveRecovery && !sessionLocked.current) flushLocal();
      sessionLocked.current = true;
      setLocked(true);
      saveScheduler.current?.dispose();
      saveScheduler.current = null;
      const recovery = editor.current?.recovery();
      const channel = recoveryChannel.current;
      if (preserveRecovery && recovery && channel)
        void channel.write(recovery).finally(() => channel.close());
      heldUnsaved.current =
        preserveRecovery && editor.current?.state.status !== "saved"
          ? (editor.current?.state.source ?? null)
          : null;
      editor.current?.dispose();
      editor.current = null;
      titleFlush.current = subtitleFlush.current = bodyFlush.current = null;
      bodyDirtyRef.current = false;
      navigationGeneration.current++;
      reviewRequest.current++;
      previewRequest.current++;
      historyRequest.current++;
      csrf.current = "";
      publishedDraft.current = null;
      publishRequest.current = null;
      unpublishRequest.current = null;
      if (!preserveRecovery) {
        setState(null);
        setSnapshot(null);
      }
      setReviewedBase(null);
      setReviewedDraft(null);
      setComparison(null);
      setPublication(null);
      setBarTitle("Content");
      document.title = "Content | Admin";
      mediaAuthorized.current = false;
      recoveryStorageKey.current = null;
      if (!preserveRecovery) recoveryChannel.current?.close();
      recoveryChannel.current = null;
      setRecoveryRead({ status: "missing" });
      setRecoveryProblem(null);
      setRecoveredAwaitingSave(false);
      // Drop any fetched saved-draft comparison and invalidate its request, so
      // a late response cannot land after logout.
      saveComparisonRequest.current += 1;
      setSaveComparison(null);
      setSaveComparisonLoading(false);
      setSaveComparisonError("");
    };
    const stopWatching = watchProtectedSession(localLogout);
    window.addEventListener(recoveryLogoutKey, localLogout);
    window.addEventListener("storage", logout);
    const guard = (event: BeforeUnloadEvent) => {
      titleFlush.current?.();
      subtitleFlush.current?.();
      bodyFlush.current?.();
      if (
        heldUnsaved.current !== null ||
        mediaPending.current ||
        bodyDirtyRef.current ||
        (editor.current && editor.current.state.status !== "saved")
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      stopWatching();
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("storage", logout);
      window.removeEventListener(recoveryLogoutKey, localLogout);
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
    setBaselineError(false);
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
        if (changed) {
          reviewRequest.current += 1;
          setReviewLoading(false);
        }
        setSnapshot((previous) =>
          previous ? { ...previous, base: confirmed } : previous,
        );
        if (changed) {
          setReviewedDraft(null);
          setReviewedBase(null);
        }
        const current = editor.current?.state;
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
            bodyDirtyRef.current,
          );
        publishedDraft.current = null;
      })
      .catch(() => {
        if (!cancelled) setBaselineError(true);
      });
    return () => {
      cancelled = true;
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
  const reviewChanges = useMemo(() => {
    if (tab !== "publish" || !reviewedDraft || !reviewedBase) return [];
    const before = reviewedBase.source;
    const after = reviewedDraft.source;
    try {
      const beforeParsed = parseEditorialSource(before);
      const afterParsed = parseEditorialSource(after);
      const reviewFields = editorialFields(record, afterParsed.data);
      return [
        ...reviewFields
          .filter(
            (field) =>
              !(afterParsed.data as Record<string, unknown>).sections ||
              field.path[0] !== "sections",
          )
          .map((field) => ({
            label: field.label,
            rich: field.rich,
            onEdit: () => {
              requestedEditingField.current = field.path.join(".");
              setTab("edit");
            },
            before: String(beforeParsed.document.getIn(field.path) ?? ""),
            after: String(afterParsed.document.getIn(field.path) ?? ""),
          })),
        ...(record.kind === "writing"
          ? writingReviewChanges(before, after)
          : structuredReviewChanges(before, after, reviewFields)),
      ];
    } catch {
      return [];
    }
  }, [
    tab,
    reviewedDraft?.source,
    reviewedBase?.source,
    record.kind,
    record.id,
  ]);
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
              Your unsaved text is still in this tab. Download it before signing
              in again.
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
        <EditorActionBar back={back} title={barTitle} />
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
  /** An unchanged record can preview its pinned baseline without writing a draft. */
  const untouched =
    state.revision === 0 && state.source === snapshot.base.source;
  let fields = editorialFields(record);
  let values: string[] = [];
  let parseable = false;
  let valid = false;
  let destinationId = record.id;
  let unsupportedPublication = false;
  let projectSectionData: Record<string, unknown> = {};
  let storyMediaIndexes: number[] = [];
  let homepageWritingSlugs: string[] | null = [];
  let homepageWritingLimit = 3;
  const fieldErrors = new Map<string, string>();
  try {
    const parsed = parsedSource;
    if (!parsed) throw new Error("invalid source");
    parseable = true;
    const metadata = parsed.data as Record<string, unknown>;
    projectSectionData = metadata;
    if (Array.isArray(metadata.story)) {
      storyMediaIndexes = metadata.story.flatMap((section, index) =>
        section && typeof section === "object" ? [index] : [],
      );
    }
    unsupportedPublication =
      (record.kind === "writing" && metadata.status !== "published") ||
      (record.kind === "work" &&
        !["featured", "listed"].includes(String(metadata.public_state))) ||
      (record.kind === "page" && record.id === "newsletter");
    const configuredSlug = (parsed.data as Record<string, unknown>).slug;
    if (
      record.kind !== "page" &&
      typeof configuredSlug === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(configuredSlug)
    )
      destinationId = configuredSlug;
    fields = editorialFields(record, parsed.data);
    values = fields.map((field) =>
      String(parsed.document.getIn(field.path) ?? field.defaultValue ?? ""),
    );
    if (record.kind === "page" && record.id === "home") {
      const sections = metadata.sections;
      const writingSection =
        sections && typeof sections === "object"
          ? (sections as Record<string, unknown>).latest_thoughts
          : null;
      const rawSelection =
        writingSection && typeof writingSection === "object"
          ? (writingSection as Record<string, unknown>).writing_slugs
          : null;
      const selected = rawSelection === undefined ? [] : rawSelection;
      homepageWritingSlugs =
        Array.isArray(selected) &&
        selected.every((slug) => typeof slug === "string")
          ? selected
          : null;
      const limit = parsed.document.getIn([
        "sections",
        "latest_thoughts",
        "limit",
      ]);
      if (typeof limit === "number" && Number.isInteger(limit) && limit > 0)
        homepageWritingLimit = limit;
      fields.forEach((field, index) => {
        if (!field.formatPath) return;
        values[index] = editableHomeSummary(
          values[index] ?? "",
          field.mentionKeysPath
            ? ((parsed.document.getIn(field.mentionKeysPath) as
                string[] | undefined) ?? [])
            : [],
          (
            parsed.data as {
              mentions: Parameters<typeof editableHomeSummary>[2];
            }
          ).mentions,
          parsed.document.getIn(field.formatPath) === "markdown",
        );
      });
    }
    const validation = validateEditorialSource(record, state.source, parsed);
    valid = validation.success;
    if (!validation.success)
      for (const issue of validation.error.issues)
        fieldErrors.set(
          issue.path.join("."),
          issue.code === "too_small" &&
            issue.origin === "string" &&
            issue.minimum === 1
            ? "This field is required."
            : issue.message,
        );
  } catch {
    /* Source remains editable and recoverable while malformed. */
  }
  // Missing fields are normal while starting a draft. Validate after leaving
  // that field, while retaining immediate feedback for malformed values.
  const inlineFieldError = (key: string) => {
    const message = fieldErrors.get(key);
    return message === "This field is required." && !visitedFields.has(key)
      ? undefined
      : message;
  };
  const validationWarning =
    !parseable ||
    [...fieldErrors].some(
      ([key, message]) =>
        message !== "This field is required." || visitedFields.has(key),
    );
  const downloadRecovery = async () => {
    if (!legacyRecovery) {
      downloadSource();
      return;
    }
    try {
      if (
        protectedSessionIsLocked() ||
        sessionLocked.current ||
        !editor.current
      )
        return;
      flushLocal();
      const controller = editor.current;
      const channel = recoveryChannel.current;
      if (!channel) throw new Error("Recovery channel unavailable");
      const contents = await channel.export(controller.recovery());
      if (protectedSessionIsLocked() || sessionLocked.current) return;
      downloadBrowserRecovery(contents, `${record.id}-draft.encrypted.json`);
    } catch (cause) {
      setRecoveryProblem(
        cause instanceof RecoveryEncryptionError &&
          cause.problem === "key-usage-limit"
          ? "key-usage-limit"
          : "unavailable",
      );
    }
  };
  const downloadSource = (source?: string, name = `${record.id}-draft.md`) => {
    if (protectedSessionIsLocked() || sessionLocked.current || !editor.current)
      return;
    if (source === undefined) {
      flushLocal();
      source = editor.current.state.source;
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
  const needsSaveComparison = saveNeedsComparison(state.saveFailureCode);
  const refusedSave = saveRefused(state.saveFailureCode);
  const savedDraftMissing =
    needsSaveComparison && saveComparison !== null && !saveComparison.draft;
  const refusal = refusedSaveCopy(state.saveFailureCode, {
    leaving: leaveRefused,
    recoverable: recoveryProblem === null,
  });
  const comparedDraft = state.conflict
    ? state.conflict.current
    : needsSaveComparison
      ? (saveComparison?.draft ?? null)
      : null;
  const compareSavedDraft = async () => {
    // Capture buffered typing locally; do not resend an unreconcilable operation.
    flushLocal();
    const request = ++saveComparisonRequest.current;
    const navigation = navigationGeneration.current;
    const controller = editor.current;
    const isCurrent = () =>
      request === saveComparisonRequest.current &&
      navigation === navigationGeneration.current &&
      controller === editor.current &&
      saveNeedsComparison(controller?.state.saveFailureCode);
    setSaveComparisonLoading(true);
    setSaveComparisonError("");
    setSaveComparison(null);
    try {
      const data = await getJson<{ draft: Draft | null }>(endpoint("draft"));
      if (data.draft === undefined) throw new Error();
      if (isCurrent()) setSaveComparison(data);
    } catch {
      if (isCurrent())
        setSaveComparisonError(
          "Couldn’t load the saved draft. Your edits are retained. Try comparing again.",
        );
    } finally {
      if (request === saveComparisonRequest.current)
        setSaveComparisonLoading(false);
    }
  };
  const refreshReview = async () => {
    const request = ++reviewRequest.current;
    const navigation = navigationGeneration.current;
    const controller = editor.current;
    setReviewLoading(true);
    setReviewedBase(null);
    const isCurrent = () =>
      request === reviewRequest.current &&
      navigation === navigationGeneration.current &&
      controller === editor.current;
    try {
      if (untouched && snapshot.base.publicationId) {
        setReviewedBase(snapshot.base);
        setReviewedDraft(null);
        return;
      }
      await ensureDraft();
      if (!isCurrent()) return;
      if (record.kind === "writing" && controller) {
        const candidate = prepareWritingPublication(controller.state.source);
        if (candidate !== controller.state.source) {
          controller.edit(candidate);
          await ensureDraft();
          if (!isCurrent()) return;
        }
      }
      // Stopped approvals are immutable. A new review may explicitly create a
      // fresh private revision with identical text, never reactivate the old job.
      if (
        publication?.phase === "cancelled" &&
        publication.revision === controller?.state.revision
      )
        await controller?.checkpoint();
      if (
        request !== reviewRequest.current ||
        navigation !== navigationGeneration.current ||
        controller !== editor.current
      )
        return;
      const response = await editorialAdminJson(endpoint("baseline"), {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        discardBody(response);
        throw new Error();
      }
      const baseline: HomeBase | undefined = (await response.json()).base;
      if (!baseline || typeof baseline.source !== "string") throw new Error();
      const completed = publicationRef.current;
      if (
        verifiedPublication(completed) &&
        reconciledPublication.current !==
          `${query}:${completed.id}:${completed.publicationId}`
      )
        await reconcilePublishedBaseline(completed, baseline);
      if (!isCurrent()) return;
      setBaselineError(false);
      publicBaseSource.current = baseline.source;
      setSnapshot((previous) =>
        previous ? { ...previous, base: baseline } : previous,
      );
      const reviewed = captureReviewedDraft(controller?.state ?? null);
      setReviewedBase(baseline);
      setReviewedDraft(reviewed);
      if (!reviewed) setError("Save your draft before reviewing changes.");
    } catch {
      if (
        request === reviewRequest.current &&
        navigation === navigationGeneration.current
      )
        setError("Couldn’t prepare this review. Your draft is retained.");
    } finally {
      if (request === reviewRequest.current) setReviewLoading(false);
    }
  };
  const refreshPreview = async () => {
    if (!previewSupported || snapshot.draft?.discardedAt) return;
    const request = ++previewRequest.current;
    const navigation = navigationGeneration.current;
    const controller = editor.current;
    setPreviewLoading(true);
    try {
      flushLocal();
      const currentSource = controller?.state;
      if (
        currentSource?.revision === 0 &&
        currentSource.source === snapshot.base.source &&
        snapshot.base.baseFileHash
      ) {
        if (validateEditorialSource(record, currentSource.source).success) {
          setError("");
          setPreviewRevision(0);
        } else setError("Correct the marked fields before previewing.");
        return;
      }
      await ensureDraft();
      if (
        request !== previewRequest.current ||
        navigation !== navigationGeneration.current ||
        controller !== editor.current
      )
        return;
      const current = controller!.state;
      if (
        current.status === "saved" &&
        current.revision > 0 &&
        validateEditorialSource(record, current.source).success
      ) {
        setError("");
        setPreviewRevision(current.revision);
      } else if (!validateEditorialSource(record, current.source).success)
        setError("Correct the marked fields before previewing.");
      // Otherwise the save banner already says why nothing was saved.
    } catch {
      if (
        request === previewRequest.current &&
        navigation === navigationGeneration.current
      )
        setError("Couldn’t prepare the preview. Your draft is retained.");
    } finally {
      if (request === previewRequest.current) setPreviewLoading(false);
    }
  };
  const loadHistory = async (beforeRevision?: number) => {
    historyRetryCursor.current = beforeRevision;
    const request = ++historyRequest.current;
    const navigation = navigationGeneration.current;
    const controller = editor.current;
    setHistoryLoading(true);
    setHistoryError(false);
    try {
      await flush();
      const data = await getJson<
        Pick<Snapshot, "history" | "nextBeforeRevision">
      >(
        `${endpoint("history")}${beforeRevision === undefined ? "" : `&beforeRevision=${beforeRevision}`}`,
      );
      if (
        request !== historyRequest.current ||
        navigation !== navigationGeneration.current ||
        controller !== editor.current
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
  const compareWebsite = async () => {
    if (comparisonLoading) return;
    setComparisonLoading(true);
    try {
      setComparison((await getJson<Snapshot>(endpoint("record"))).base);
      setError("");
    } catch {
      setError("Couldn’t load the current website source. Try again.");
    } finally {
      setComparisonLoading(false);
    }
  };
  const openHistory = () => openPanel("history");
  workspaceActions.current = {
    preview: refreshPreview,
    review: refreshReview,
    history: loadHistory,
  };
  const reviewedSource = reviewedDraft?.source ?? state.source;
  const reviewCurrent =
    matchesReviewedDraft(reviewedDraft, state) && reviewedBase !== null;
  const saveStatus = saveStatusFromController(state, {
    discarded: Boolean(snapshot.draft?.discardedAt),
    bodyDirty,
    localPreview,
    publication,
    publicationStale,
  });
  const quietPublication = Boolean(
    publication &&
    publication.action !== "unpublish" &&
    publicationProgress(publication, publicationStale).variant === "success",
  );
  const publicationActive = Boolean(
    publication &&
    !["live", "cancelled"].includes(publication.phase) &&
    !publication.publicationId,
  );
  const needsNewPublicationReview =
    publication?.phase === "cancelled" &&
    publication.revision === state.revision;
  const baselinePending =
    baselineError ||
    (verifiedPublication(publication) &&
      reconciledPublication.current !==
        `${query}:${publication.id}:${publication.publicationId}`);
  const publishedCurrent =
    !baselinePending &&
    Boolean(snapshot.base.publicationId) &&
    sourceIsPublic(record, snapshot.base.source) &&
    state.source === snapshot.base.source &&
    !bodyDirty &&
    !uploadPending;
  const publishUnavailable = baselinePending
    ? "Refreshing the published comparison. Your newer edits are retained."
    : preflightIssues.length
      ? "Resolve the publication issues, then review your changes again."
      : uploadPending
        ? "Finish uploading or close the image crop before publishing."
        : localPreview
          ? "Publishing is available in the production editor. This draft stays local."
          : snapshot.publishing !== "ready"
            ? "Publishing is not configured. Your private draft is retained."
            : publicationActive
              ? "A publication is already in progress. See its status below; you can keep editing privately."
              : needsNewPublicationReview
                ? "This publication was stopped. Review again to prepare a new private revision."
                : unsupportedPublication
                  ? "Publishing keeps a piece visible. To take it off the website, use Unpublish; scheduling is not available yet. Update visibility in Properties or source before reviewing again; your draft is retained."
                  : !valid
                    ? "Correct the marked fields before publishing."
                    : snapshot.draft?.discardedAt
                      ? "Recover this draft before publishing."
                      : publishedCurrent ||
                          (untouched && snapshot.base.publicationId)
                        ? "There are no changes to publish."
                        : !reviewCurrent || reviewLoading
                          ? "Waiting for the latest saved revision to finish reviewing."
                          : state.source === snapshot.base.source &&
                              snapshot.base.publicationId
                            ? "There are no changes to publish."
                            : null;
  const reviewFeedback = publishedCurrent
    ? publishUnavailable
    : error && !preflightIssues.length
      ? error
      : publishing
        ? "Submitting the reviewed revision…"
        : publication &&
            !verifiedPublication(publication) &&
            (publicationActive || publication.publicationId)
          ? publicationProgress(publication, publicationStale).message
          : publishUnavailable;
  // Visibility on the website follows the public base, not the private draft.
  // A record that was never public has nothing to take down.
  const onWebsite = Boolean(snapshot.base.publicationId);
  const basePublic = sourceIsPublic(record, snapshot.base.source);
  const directRecord = canUnpublish(record) && onWebsite;
  const hiddenFromSite = directRecord && !basePublic;
  const unpublishAvailable =
    directRecord &&
    basePublic &&
    snapshot.publishing === "ready" &&
    !localPreview &&
    !publicationActive;
  const unpublish = async () => {
    if (unpublishing || !canUnpublish(record)) return;
    const navigation = navigationGeneration.current;
    unpublishRequest.current ??= crypto.randomUUID();
    const operationId = unpublishRequest.current;
    let refusal: string | null = null;
    setUnpublishing(true);
    setPreflightIssues([]);
    setError("");
    try {
      // Review against the server's current public source, never a cached one.
      const response = await editorialAdminJson(endpoint("baseline"), {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        discardBody(response);
        throw new Error();
      }
      const base: HomeBase | undefined = (await response.json()).base;
      if (!base || typeof base.source !== "string") throw new Error();
      if (navigation !== navigationGeneration.current) return;
      setSnapshot((previous) => (previous ? { ...previous, base } : previous));
      if (!sourceIsPublic(record, base.source)) {
        refusal = "This is already hidden from the website.";
        throw new Error();
      }
      const result = await post("unpublish", {
        expectedRevision: editor.current?.state.revision ?? 0,
        operationId,
        reviewedSourceSha256: await publicationSourceHash(
          unpublishedSource(record, base.source),
        ),
        expectedBaselineSha256: await publicationSourceHash(base.source),
        expectedPublicationId: base.publicationId ?? null,
      });
      if (result.publication) setPublication(result.publication);
      if (!result.publication || result.error) {
        if (navigation === navigationGeneration.current)
          setPreflightIssues(publicationIssues(result.issues));
        const reasons: Record<string, string> = {
          publication_in_progress:
            "A publication for this piece is still in progress. Its status is shown below; let it finish or stop it first.",
          already_hidden: "This is already hidden from the website.",
          baseline_changed:
            "The website changed while you were confirming. Nothing was changed; try again.",
          unpublish_unsupported:
            "Pages stay on the website. Unpublishing applies to writing and work.",
        };
        refusal =
          typeof result.error === "string"
            ? (publicationRefusal(result.error) ??
              reasons[result.error] ??
              "Unpublishing was refused. Nothing was changed.")
            : null;
        if (refusal) unpublishRequest.current = null;
        throw new Error();
      }
      unpublishRequest.current = null;
      setPublicationStale(false);
      setConfirmingUnpublish(false);
    } catch {
      if (navigation === navigationGeneration.current)
        setError(
          refusal ??
            "Couldn’t confirm unpublishing. Try again; it reuses the same request and won’t run twice.",
        );
    } finally {
      setUnpublishing(false);
    }
  };
  const publicationControls = publication ? (
    <>
      {publication.canCancel && (
        <Button
          label="Stop publishing"
          size="sm"
          clickAction={() => changePublication("cancel-publication")}
        />
      )}
      {publication.blocked &&
        publication.blocked !== "publication_base_changed" && (
          <Button
            label={
              publication.publicationId
                ? "Retry verification"
                : "Retry publishing"
            }
            size="sm"
            clickAction={() => changePublication("retry-publication")}
          />
        )}
    </>
  ) : null;
  async function readPublication(
    operationId: string,
  ): Promise<VisiblePublication | null> {
    const response = await editorialAdminJson(
      `${endpoint("publication")}&operationId=${encodeURIComponent(operationId)}`,
      {
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok) {
      discardBody(response);
      throw new Error();
    }
    return (await response.json()).publication ?? null;
  }
  async function changePublication(
    action: "cancel-publication" | "retry-publication",
  ) {
    if (!publication) return;
    const operationId = publication.id;
    let confirmed: VisiblePublication | null = null;
    try {
      const result = await post(action, {
        expectedRevision: state!.revision,
        operationId,
        expectedVersion: publication.version,
      });
      // Never turn a paused job into apparent progress by clearing its error locally.
      confirmed = result.publication ?? (await readPublication(operationId));
      if (confirmed) {
        setPublication(confirmed);
        setPublicationStale(false);
        if (confirmed.phase === "cancelled") publishRequest.current = null;
      }
      if (!result.ok || !confirmed) throw new Error();
      setError("");
    } catch {
      setError(
        confirmed
          ? "Publication changed before that action completed. Its current status is shown; review it before retrying."
          : "Couldn’t confirm that action. Check publication status before retrying. Your draft is retained.",
      );
      setPublicationStale(!confirmed);
    }
  }
  const publishNow = async () => {
    const baseline = reviewedBase;
    if (publishPending.current || !reviewCurrent || reviewLoading || !baseline)
      return;
    publishPending.current = true;
    const navigation = navigationGeneration.current;
    const reviewed = reviewedDraft;
    let submittedRequestId: string | null = null;
    let refusalMessage: string | null = null;
    setPublishing(true);
    setPreflightIssues([]);
    setError("");
    try {
      await ensureDraft();
      const current = editor.current!.state;
      if (
        current.status !== "saved" ||
        !matchesReviewedDraft(reviewed, current) ||
        navigation !== navigationGeneration.current ||
        !validateEditorialSource(record, current.source).success
      )
        throw new Error();
      if (publishRequest.current?.revision !== current.revision)
        publishRequest.current = {
          revision: current.revision,
          id: crypto.randomUUID(),
        };
      submittedRequestId = publishRequest.current.id;
      const result = await post(
        "publish",
        {
          expectedRevision: current.revision,
          operationId: publishRequest.current.id,
          discloseSource: true,
          reviewedSourceSha256: await publicationSourceHash(current.source),
          expectedBaselineSha256: await publicationSourceHash(baseline.source),
          expectedPublicationId: baseline.publicationId ?? null,
        },
        () =>
          navigation === navigationGeneration.current &&
          matchesReviewedDraft(reviewed, editor.current?.state ?? null),
      );
      if (!result.publication || result.error) {
        if (result.publication) setPublication(result.publication);
        if (
          navigation === navigationGeneration.current &&
          matchesReviewedDraft(reviewed, editor.current?.state ?? null)
        )
          setPreflightIssues(publicationIssues(result.issues));
        const reasons: Record<string, string> = {
          publication_in_progress:
            "This record already has a publication in progress. Its current status is shown below; retry or stop that operation before publishing another revision.",
          revision_conflict:
            "The saved draft changed. Review the latest revision before publishing.",
          publication_review_upgrade_required:
            "This tab needs the current editor. Your draft is saved; reload, then review again.",
          unsupported_visibility_change:
            "Publishing keeps a piece visible. To take it off the website, use Unpublish; scheduling is not available yet. Your draft is retained.",
          invalid_source:
            "Correct the marked content fields, then review again. Your draft is retained.",
          invalid_request:
            "This review could not be accepted. Reload the editor and review the saved draft again.",
        };
        refusalMessage =
          typeof result.error === "string"
            ? (publicationRefusal(result.error) ??
              reasons[result.error] ??
              null)
            : null;
        throw new Error();
      }
      publishedDraft.current = {
        operationId: result.publication.id,
        revision: current.revision,
        source: current.source,
      };
      setPublicationStale(false);
      setPublication(result.publication);
    } catch {
      // A lost HTTP response is ambiguous: the durable job may already exist.
      // Reconcile the same operation before offering another submission.
      let confirmed: VisiblePublication | null = null;
      try {
        if (submittedRequestId)
          confirmed = await readPublication(submittedRequestId);
      } catch {
        /* Keep the retry identity when status is unavailable too. */
      }
      if (confirmed) {
        setPublication(confirmed);
        setPublicationStale(false);
        if (reviewed)
          publishedDraft.current = {
            operationId: confirmed.id,
            revision: reviewed.revision,
            source: reviewed.source,
          };
      } else if (navigation === navigationGeneration.current) {
        setError(
          refusalMessage ??
            (submittedRequestId
              ? "Couldn’t confirm publication. Your draft is retained. Retry uses the same request and won’t publish twice."
              : "The draft changed before publishing. Review the latest saved changes before approving."),
        );
      }
    } finally {
      publishPending.current = false;
      setPublishing(false);
    }
  };
  const discarded = Boolean(snapshot.draft?.discardedAt);
  const livePath =
    record.kind === "page"
      ? record.id === "home"
        ? "/"
        : `/${record.id}`
      : `/${record.kind}/${destinationId}`;
  const onSite = onWebsite && (record.kind === "page" || basePublic);
  const editPublicationIssue = (issue: SnapshotIssue) => {
    if (
      !issue.record ||
      issue.record.kind !== record.kind ||
      issue.record.id !== record.id
    )
      return false;
    requestedEditingField.current = issue.field;
    if (tab === "edit") {
      const target = fieldElements.current
        .get(issue.field)
        ?.querySelector<HTMLElement>(
          'input, textarea, [contenteditable="true"]',
        );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: "instant" });
      if (!target) setTab("source");
    } else setTab(fieldElements.current.has(issue.field) ? "edit" : "source");
    return true;
  };
  const fieldKey = (field: { path: string[] }) => field.path.join(".");
  const invalidInlineField = fields.find((field) =>
    fieldErrors.has(fieldKey(field)),
  );
  const completeDraftDetails = () => {
    if (!invalidInlineField) {
      openPanel("properties");
      return;
    }
    const key = fieldKey(invalidInlineField);
    requestedEditingField.current = key;
    openPanel(null);
    if (tab !== "edit") {
      setTab("edit");
      return;
    }
    if (fieldFocusFrame.current !== null)
      cancelAnimationFrame(fieldFocusFrame.current);
    // Wait for blur validation and the button's native press handling to settle.
    fieldFocusFrame.current = requestAnimationFrame(() => {
      fieldFocusFrame.current = null;
      if (sessionLocked.current || workspaceState.current.view !== "edit")
        return;
      if (requestedEditingField.current === key)
        requestedEditingField.current = null;
      const field = fieldElements.current.get(key);
      const target =
        field?.querySelector<HTMLElement>(
          '[contenteditable="true"][role="textbox"]',
        ) ??
        field?.querySelector<HTMLElement>(
          'textarea, input:not([type="hidden"])',
        );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: "instant" });
    });
  };
  /** Return in a title moves to the next field's own input. */
  const focusAfter = (index: number) => {
    for (const field of fields.slice(index + 1)) {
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
  const editSource = (transform: (source: string) => string) => {
    if (sessionLocked.current || !editor.current) return;
    editor.current.edit(transform(editor.current.state.source));
  };
  const markDirty = () => {
    if (sessionLocked.current || !editor.current) return;
    editGeneration.current += 1;
    bodyDirtyRef.current = true;
    setBodyDirty(true);
    saveScheduler.current?.changed();
  };
  const onProjectSectionEdit = (edit: ProjectSectionEdit) => {
    if (
      sessionLocked.current ||
      !editor.current ||
      mediaPending.current ||
      discarded
    )
      return;
    flushLocal();
    editor.current.edit(editProjectSections(editor.current.state.source, edit));
  };
  const bar = (
    <EditorActionBar
      back={back}
      title={barTitle}
      save={saveStatus}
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
                flushLocal();
                const source = editor.current?.state.source;
                if (source && validateEditorialSource(record, source).success) {
                  setTab("preview");
                  return;
                }
                setTab("edit");
                setVisitedFields(
                  (previous) => new Set([...previous, ...fieldErrors.keys()]),
                );
                requestAnimationFrame(() => {
                  document
                    .querySelector<HTMLElement>(
                      '#astryx-app-shell-main [aria-invalid="true"]',
                    )
                    ?.focus();
                });
              },
            }
          : undefined
      }
      publish={{
        label:
          tab === "publish"
            ? "Review open"
            : publishedCurrent
              ? "Published"
              : hiddenFromSite
                ? "Publish again"
                : "Publish",
        isPublished: publishedCurrent,
        isLoading: reviewLoading && tab === "publish",
        isDisabled:
          tab !== "publish" &&
          (!valid || discarded || publishedCurrent || uploadPending),
        onClick: () => {
          setConfirmingUnpublish(false);
          setTab(tab === "publish" ? "edit" : "publish");
        },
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
        onClick: () => void openHistory(),
      }}
      menu={[
        {
          items: [
            ...(onSite && publicUrl
              ? [
                  {
                    label: "Open on site",
                    onClick: () =>
                      window.open(
                        publicUrl(livePath),
                        "_blank",
                        "noopener,noreferrer",
                      ),
                  },
                ]
              : []),
          ],
        },
        {
          title: "Inspect",
          items: [
            ...(publication
              ? [
                  {
                    label: "Publication details",
                    onClick: () =>
                      openPanel(panel === "publication" ? null : "publication"),
                  },
                ]
              : []),
            { label: "View source", onClick: () => setTab("source") },
            {
              label: "Compare with website",
              isDisabled: comparisonLoading,
              onClick: () => void compareWebsite(),
            },
          ],
        },
        {
          title: "Draft",
          items: [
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
            {
              label: "Download Markdown source (plaintext)",
              onClick: () => downloadSource(),
            },
            {
              label: "Import draft…",
              isDisabled: uploadPending || importing || discarded,
              onClick: () => importInput.current?.click(),
            },
            ...(state.status === "unsaved" &&
            !needsSaveComparison &&
            !refusedSave
              ? [
                  {
                    label: "Save now",
                    isDisabled: discarded,
                    onClick: () => void flush(),
                  },
                ]
              : []),
          ],
        },
        {
          items:
            tab !== "publish" && unpublishAvailable
              ? [
                  {
                    label: "Unpublish",
                    onClick: () => setConfirmingUnpublish(true),
                  },
                ]
              : [],
        },
      ]}
    />
  );
  const showFields = tab === "edit" || tab === "publish";
  return (
    <VStack
      gap={3}
      className="editor-workspace writing-workspace"
      // Review is a sheet over the editor, so the page keeps the edit layout.
      data-editor-view={tab === "publish" ? "edit" : tab}
      data-review-open={tab === "publish" || undefined}
    >
      {bar}
      {confirmingUnpublish && unpublishAvailable && (
        <Banner
          role="alert"
          status="warning"
          title={`Unpublish this ${record.kind === "work" ? "project" : "piece"}?`}
          endContent={
            <HStack gap={2}>
              <Button
                label="Keep it published"
                size="sm"
                variant="ghost"
                isDisabled={unpublishing}
                onClick={() => setConfirmingUnpublish(false)}
              />
              <Button
                label="Unpublish"
                size="sm"
                variant="primary"
                isLoading={unpublishing}
                clickAction={unpublish}
              />
            </HStack>
          }
        />
      )}
      {publication && !quietPublication && panel !== "publication" && (
        <PublicationProgress
          onEditIssue={editPublicationIssue}
          publication={publication}
          stale={publicationStale}
          compact
        >
          <Button
            label="Publication details"
            size="sm"
            variant="ghost"
            onClick={() => openPanel("publication")}
          />
        </PublicationProgress>
      )}
      <HStack
        className="record-workspace-layout"
        data-record-workspace
        data-review-open={tab === "publish" || undefined}
        gap={6}
        vAlign="start"
      >
        <VStack className="record-workspace-main" gap={5}>
          {discarded && (
            <Button
              label="Recover draft"
              clickAction={async () => {
                try {
                  const result = await post("restore", {
                    expectedRevision: state.revision,
                  });
                  if (!result.draft) throw new Error();
                  announceRecordFreshness(
                    record,
                    result.draft,
                    snapshot.base.source,
                  );
                  setSnapshot({ ...snapshot, draft: result.draft });
                  resetBuffers();
                  editor.current!.resolve(result.draft, false);
                  toast({ body: "Draft recovered", uniqueID: "draft-recover" });
                } catch {
                  setError(
                    "Recovery failed. Reload to compare the latest revision.",
                  );
                }
              }}
            />
          )}
          {recoveryProblem && (
            <BrowserRecoveryNotice
              problem={recoveryProblem}
              hasPlaintextSourceDownload
              onDownload={
                editor.current
                  ? async () => {
                      try {
                        if (
                          protectedSessionIsLocked() ||
                          sessionLocked.current ||
                          !editor.current
                        )
                          return;
                        // Capture pending title/body input without sending or
                        // retrying a save, including when storage is denied.
                        flushLocal();
                        const controller = editor.current;
                        if (!controller || sessionLocked.current) return;
                        const channel = recoveryChannel.current;
                        if (!channel)
                          throw new Error("Recovery channel unavailable");
                        const contents = await channel.export(
                          controller.recovery(),
                        );
                        if (protectedSessionIsLocked() || sessionLocked.current)
                          return;
                        downloadBrowserRecovery(contents);
                      } catch (cause) {
                        setRecoveryProblem(
                          cause instanceof RecoveryEncryptionError &&
                            cause.problem === "key-usage-limit"
                            ? "key-usage-limit"
                            : "unavailable",
                        );
                      }
                    }
                  : undefined
              }
              candidates={
                recoveryRead.status === "changed" && !discarded
                  ? recoveryRead.candidates?.map(({ label, value }) => ({
                      label,
                      source: value.source,
                      onChoose: async () => {
                        const channel = recoveryChannel.current;
                        const controller = editor.current;
                        if (!channel || !controller) return;
                        const problem = await channel.choose(value);
                        if (recoveryChannel.current !== channel) return;
                        setRecoveryProblem(problem);
                        if (!problem) {
                          recoveryAwaitingSave.current = true;
                          setRecoveredAwaitingSave(true);
                          resetBuffers();
                          controller.recover(value);
                        }
                      },
                    }))
                  : []
              }
            />
          )}
          {recoveredAwaitingSave && (
            <Banner
              role="status"
              status="info"
              title="Recovered edits are ready to review"
              endContent={
                <Button
                  label="Save recovered edits"
                  size="sm"
                  clickAction={async () => {
                    recoveryAwaitingSave.current = false;
                    setRecoveredAwaitingSave(false);
                    await flush();
                  }}
                />
              }
            />
          )}
          {/* One error surface: a refusal, a failed save, a conflict or the
              latest action's error, never several at once. */}
          {needsSaveComparison ? (
            <VStack gap={2}>
              <Banner
                role="alert"
                status="warning"
                title={
                  savedDraftMissing
                    ? savedDraftNotFound.title
                    : "Compare before saving again"
                }
                description={
                  savedDraftMissing
                    ? savedDraftNotFound.description
                    : state.saveFailureCode === "idempotency_key_reused"
                      ? "This save’s request ID was already used for different content, so its result could not be confirmed. Your edits are retained. Compare the saved draft before choosing which version to keep."
                      : "The result of an older save could not be confirmed. Your edits are retained. Compare the saved draft before choosing which version to keep."
                }
                endContent={
                  <HStack gap={2} wrap="wrap">
                    <Button
                      label="Compare saved draft"
                      size="sm"
                      isLoading={saveComparisonLoading}
                      clickAction={compareSavedDraft}
                    />
                    <Button
                      label={
                        legacyRecovery
                          ? "Download encrypted draft"
                          : "Download Markdown"
                      }
                      size="sm"
                      isDisabled={recoveryProblem === "key-usage-limit"}
                      onClick={() => downloadRecovery()}
                    />
                  </HStack>
                }
              />
              {(saveComparisonError || error) && (
                <Text role="alert">{saveComparisonError || error}</Text>
              )}
            </VStack>
          ) : state.saveFailed && refusedSave ? (
            <RecoveryBanner
              title={refusal.title}
              description={refusal.description}
              actionLabel={
                legacyRecovery
                  ? "Download encrypted draft"
                  : "Download Markdown"
              }
              onRetry={
                recoveryProblem === "key-usage-limit"
                  ? undefined
                  : () => downloadRecovery()
              }
            />
          ) : state.saveFailed ? (
            <RecoveryBanner
              title="Draft could not be saved"
              description={
                error ||
                (state.saveFailureCode === "draft_base_changed"
                  ? "The website version changed while this draft was saving. Your edits are still here. Retry saving before leaving this page."
                  : "Your edits are still here. Retry saving before leaving this page.")
              }
              actionLabel="Retry save"
              onRetry={() => flush()}
            />
          ) : error ? (
            <RecoveryBanner
              title={error}
              actionLabel={
                legacyRecovery
                  ? "Download encrypted draft"
                  : "Download Markdown"
              }
              onRetry={
                recoveryProblem === "key-usage-limit"
                  ? undefined
                  : () => downloadRecovery()
              }
            />
          ) : null}
          {error && tab !== "publish" && (
            <PublicationIssues
              issues={preflightIssues}
              onEdit={editPublicationIssue}
            />
          )}
          {comparisonLoading && <Spinner label="Loading website source…" />}
          {comparison && (
            <VStack gap={2}>
              <TextArea
                label="Current website source"
                value={comparison.source}
                isReadOnly
                rows={5}
              />
              <TextArea
                label="Your draft source"
                value={state.source}
                isReadOnly
                rows={5}
              />
              <HStack gap={2} wrap="wrap">
                <Button
                  label="Keep draft over this website version"
                  isDisabled={
                    state.status !== "saved" ||
                    discarded ||
                    Boolean(
                      publication &&
                      !["live", "cancelled"].includes(publication.phase),
                    )
                  }
                  clickAction={async () => {
                    try {
                      await ensureDraft();
                      const current = editor.current!.state;
                      if (current.status !== "saved") throw new Error();
                      const result = await post("rebase", {
                        source: current.source,
                        expectedRevision: current.revision,
                        requestId: crypto.randomUUID(),
                        reviewedBaseCommit: comparison.baseCommit,
                        reviewedBaseFileHash: comparison.baseFileHash,
                      });
                      if (result.error === "upstream_changed") {
                        setComparison(result.base);
                        setError(
                          "The website changed again. Compare the updated source before continuing.",
                        );
                        return;
                      }
                      if (!result.ok) throw new Error();
                      setSnapshot({
                        ...snapshot,
                        base: comparison,
                        draft: result.draft,
                      });
                      editor.current!.resolve(
                        result.draft,
                        editor.current!.state.source !== result.draft.source,
                      );
                      setComparison(null);
                      setPreviewRevision(null);
                      setError("");
                    } catch {
                      setError(
                        "Couldn’t update the draft base. Reload to compare the latest saved revision.",
                      );
                    }
                  }}
                />
                <IconButton
                  label="Close comparison"
                  tooltip="Close comparison"
                  variant="ghost"
                  icon={<XIcon weight="regular" aria-hidden="true" />}
                  onClick={() => setComparison(null)}
                />
              </HStack>
            </VStack>
          )}
          {(state.conflict || (needsSaveComparison && saveComparison)) && (
            <VStack gap={2}>
              {state.conflict && (
                <Banner
                  role="alert"
                  status="warning"
                  title={
                    comparedDraft
                      ? "Another edit was saved"
                      : savedDraftNotFound.title
                  }
                  description={
                    comparedDraft
                      ? "Compare the saved source with your draft before choosing which version to keep."
                      : savedDraftNotFound.description
                  }
                />
              )}
              {comparedDraft && (
                <TextArea
                  label="Saved on another tab or device"
                  value={comparedDraft.source}
                  isReadOnly
                  rows={5}
                />
              )}
              <TextArea
                label="Your retained draft"
                value={state.source}
                isReadOnly
                rows={5}
              />
              {needsSaveComparison &&
                comparedDraft &&
                comparedDraft.discardedAt !== null && (
                  <VStack gap={2}>
                    <Text>This saved draft was discarded</Text>
                    <Button
                      label="Restore saved draft"
                      clickAction={async () => {
                        const controller = editor.current;
                        const navigation = navigationGeneration.current;
                        const request = saveComparisonRequest.current;
                        const isCurrent = () =>
                          controller === editor.current &&
                          navigation === navigationGeneration.current &&
                          request === saveComparisonRequest.current &&
                          saveNeedsComparison(
                            controller?.state.saveFailureCode,
                          );
                        try {
                          const result = await post("restore", {
                            expectedRevision: comparedDraft.revision,
                          });
                          if (!result.draft) throw new Error();
                          announceRecordFreshness(
                            record,
                            result.draft,
                            snapshot.base.source,
                          );
                          if (!isCurrent()) return;
                          setSaveComparison({ draft: result.draft });
                        } catch {
                          if (isCurrent())
                            setSaveComparisonError(
                              "Couldn’t restore the saved draft. Your edits are retained. Compare again before retrying.",
                            );
                        }
                      }}
                    />
                  </VStack>
                )}
              <HStack gap={2}>
                <Button
                  label="Keep my version"
                  isDisabled={Boolean(
                    comparedDraft && comparedDraft.discardedAt !== null,
                  )}
                  clickAction={async () => {
                    flushLocal();
                    // Without a saved draft this starts a new one from the edits.
                    editor.current!.resolve(comparedDraft, true);
                    setSaveComparison(null);
                    setSaveComparisonError("");
                    setError("");
                    setReviewedDraft(null);
                    setPreviewRevision(null);
                    await flush();
                  }}
                />
                {comparedDraft && (
                  <Button
                    label="Use saved version"
                    isDisabled={comparedDraft.discardedAt !== null}
                    onClick={() => {
                      resetBuffers();
                      editor.current!.resolve(comparedDraft, false);
                      setSaveComparison(null);
                      setSaveComparisonError("");
                      setError("");
                      setReviewedDraft(null);
                      setPreviewRevision(null);
                    }}
                  />
                )}
              </HStack>
            </VStack>
          )}
          {tab === "source" && (
            <HStack gap={2} hAlign="between" vAlign="center">
              <Heading level={2}>Source</Heading>
              <IconButton
                label="Close source"
                tooltip="Close source"
                variant="ghost"
                icon={<XIcon weight="regular" aria-hidden="true" />}
                onClick={() => setTab("edit")}
              />
            </HStack>
          )}
          {tab === "preview" &&
            previewSupported &&
            (previewRevision !== null ? (
              <SavedArticlePreview
                title={`${record.id} draft preview`}
                src={`/preview/${record.kind === "page" && record.id === "home" ? "home" : "record"}?${query}&revision=${previewRevision}${previewRevision === 0 ? `&baseline=${encodeURIComponent(snapshot.base.baseFileHash ?? "")}` : ""}`}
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
          {(showFields || record.kind === "writing") && (
            <VStack
              gap={0}
              hidden={!showFields}
              style={!showFields ? { display: "none" } : undefined}
              onFocusCapture={(event) => {
                const target = event.target as HTMLElement;
                if (target.matches('textarea, input, [contenteditable="true"]'))
                  lastEditingFocus.current = target;
              }}
            >
              {record.kind === "page" && record.id === "home" && (
                <nav
                  aria-label="Homepage sections"
                  className="editor-home-jumps"
                >
                  {fields
                    .filter(
                      (field, index) =>
                        index === 0 ||
                        field.group ||
                        fieldKey(field) === "sections.past_work.label",
                    )
                    .map((field) => {
                      const key = fieldKey(field);
                      const label =
                        field.group ??
                        (key === "sections.past_work.label"
                          ? "Section labels"
                          : "Introduction");
                      return (
                        <a key={key} href={`#home-field-${key}`}>
                          {label}
                        </a>
                      );
                    })}
                  <a href="#home-featured-writing">Featured writing</a>
                </nav>
              )}
              <FormLayout>
                {fields.map((field, index) => (
                  <VStack
                    gap={2}
                    key={fieldKey(field)}
                    id={
                      record.kind === "page" && record.id === "home"
                        ? `home-field-${fieldKey(field)}`
                        : undefined
                    }
                    onBlurCapture={(event) => {
                      if (
                        event.relatedTarget instanceof Node &&
                        event.currentTarget.contains(event.relatedTarget)
                      )
                        return;
                      const key = fieldKey(field);
                      setVisitedFields((current) =>
                        current.has(key) ? current : new Set([...current, key]),
                      );
                    }}
                    ref={(element) => {
                      if (element)
                        fieldElements.current.set(fieldKey(field), element);
                      else fieldElements.current.delete(fieldKey(field));
                    }}
                  >
                    {record.kind === "page" &&
                      record.id === "home" &&
                      (index === 0 ||
                        fieldKey(field) === "sections.past_work.label") && (
                        <Text weight="semibold">
                          {index === 0 ? "Introduction" : "Section labels"}
                        </Text>
                      )}
                    {field.group && (
                      <Text weight="semibold">
                        {field.group}
                        {field.group.startsWith("Shared ")
                          ? " (site-wide)"
                          : ""}
                      </Text>
                    )}
                    {record.kind === "work" && parseable && (
                      <ProjectFieldControls
                        data={projectSectionData}
                        path={field.path}
                        position="before"
                        disabled={uploadPending || discarded}
                        onEdit={onProjectSectionEdit}
                      />
                    )}
                    {index === 0 ? (
                      <DocumentTitle
                        resetGeneration={resetGeneration}
                        key={fieldKey(field)}
                        label={field.label}
                        value={values[index] ?? ""}
                        disabled={!parseable || discarded}
                        error={inlineFieldError(fieldKey(field))}
                        flushRef={titleFlush}
                        onDirty={markDirty}
                        onEnter={() => focusAfter(index)}
                        onDraftTitle={(value) => {
                          if (!titled || sessionLocked.current) return;
                          setBarTitle(value || untitled);
                          onTitleChange?.(value);
                          document.title = `${value || untitled} | Admin`;
                        }}
                        onCommit={(value) =>
                          editSource((source) =>
                            setEditorialField(source, field.path, value),
                          )
                        }
                      />
                    ) : fieldKey(field) === "opening" ? (
                      <AutoSizeTextArea
                        key="opening"
                        label={field.label}
                        size="sm"
                        value={values[index] ?? ""}
                        isDisabled={!parseable || discarded}
                        status={
                          inlineFieldError("opening")
                            ? {
                                type: "error",
                                message: inlineFieldError("opening"),
                              }
                            : undefined
                        }
                        onChange={(value) =>
                          editSource((source) =>
                            setEditorialField(source, field.path, value),
                          )
                        }
                      />
                    ) : field.rich ? (
                      <RichTextField
                        resetGeneration={resetGeneration}
                        compact={record.kind === "writing" && index === 1}
                        limit={field.limit}
                        tools={
                          record.kind === "page" && record.id === "home"
                            ? undefined
                            : ["bold", "italic", "link"]
                        }
                        flushRef={
                          record.kind === "writing" ? subtitleFlush : undefined
                        }
                        onDirty={
                          record.kind === "writing" ? markDirty : undefined
                        }
                        key={fieldKey(field)}
                        label={field.label}
                        validationError={inlineFieldError(fieldKey(field))}
                        value={values[index] ?? ""}
                        disabled={!parseable || discarded}
                        onChange={(value) => {
                          if (sessionLocked.current || !editor.current) return;
                          let next = setEditorialField(
                            editor.current!.state.source,
                            field.path,
                            value,
                          );
                          if (field.formatPath)
                            next = setEditorialField(
                              next,
                              field.formatPath,
                              "markdown",
                            );
                          editor.current!.edit(next);
                        }}
                      />
                    ) : (
                      <AutoSizeTextArea
                        key={fieldKey(field)}
                        label={field.label}
                        status={
                          inlineFieldError(fieldKey(field))
                            ? {
                                type: "error",
                                message: inlineFieldError(fieldKey(field)),
                              }
                            : undefined
                        }
                        value={values[index] ?? ""}
                        isDisabled={!parseable || discarded}
                        onChange={(value) =>
                          editSource((source) =>
                            setEditorialField(source, field.path, value),
                          )
                        }
                      />
                    )}
                    {record.kind === "work" && parseable && (
                      <ProjectFieldControls
                        data={projectSectionData}
                        path={field.path}
                        position="after"
                        disabled={uploadPending || discarded}
                        onEdit={onProjectSectionEdit}
                      />
                    )}
                  </VStack>
                ))}
                {record.kind === "page" &&
                  record.id === "home" &&
                  parseable && (
                    <VStack id="home-featured-writing" gap={0}>
                      {homepageWritingSlugs === null ? (
                        <Banner
                          role="alert"
                          status="warning"
                          title="Homepage article selection needs repair"
                          endContent={
                            <Button
                              label="Edit source"
                              size="sm"
                              onClick={() => setTab("source")}
                            />
                          }
                        />
                      ) : (
                        <HomepageWritingSelection
                          value={homepageWritingSlugs}
                          options={homepageWritingOptions}
                          limit={homepageWritingLimit}
                          disabled={discarded}
                          onChange={(slugs) => {
                            if (discarded || !editor.current) return;
                            editor.current.edit(
                              setEditorialField(
                                editor.current.state.source,
                                [
                                  "sections",
                                  "latest_thoughts",
                                  "writing_slugs",
                                ],
                                slugs,
                              ),
                            );
                          }}
                        />
                      )}
                    </VStack>
                  )}
                {record.kind === "work" && parseable && (
                  <ProjectSections
                    source={state.source}
                    errors={fieldErrors}
                    disabled={uploadPending || discarded}
                    onEdit={onProjectSectionEdit}
                  />
                )}
                {record.kind === "work" &&
                  parseable &&
                  [undefined, ...storyMediaIndexes].map((storyIndex) => (
                    <ProjectMedia
                      key={
                        storyIndex === undefined
                          ? "project"
                          : `story-${storyIndex}`
                      }
                      storyIndex={storyIndex}
                      source={state.source}
                      errors={fieldErrors}
                      disabled={discarded}
                      siteUrl={siteConfig.url}
                      onEdit={(edit) => {
                        const current = editor.current;
                        if (!current || !mediaAuthorized.current || discarded)
                          return;
                        try {
                          current.edit(
                            editProjectMedia(current.state.source, edit),
                          );
                        } catch {
                          setError(
                            "The section changed during this media edit. Your draft is preserved. Retry the image on the current section.",
                          );
                        }
                      }}
                      onPendingChange={(pending) => {
                        const slot =
                          storyIndex === undefined
                            ? "project"
                            : `story-${storyIndex}`;
                        if (pending) pendingMediaSlots.current.add(slot);
                        else pendingMediaSlots.current.delete(slot);
                        const anyPending = pendingMediaSlots.current.size > 0;
                        mediaPending.current = anyPending;
                        setUploadPending(anyPending);
                        if (!anyPending)
                          setError((current) =>
                            current === mediaHoldMessage ? "" : current,
                          );
                      }}
                    />
                  ))}
                {record.kind === "writing" && parseable && (
                  <ArticleBody
                    resetGeneration={resetGeneration}
                    flushRef={bodyFlush}
                    onDirty={markDirty}
                    value={parsedSource?.body ?? ""}
                    disabled={discarded}
                    onChange={(body) => {
                      if (sessionLocked.current || !editor.current) return;
                      const source = editor.current!.state.source;
                      const oldBody = parseEditorialSource(source).body;
                      editor.current!.edit(
                        source.slice(0, source.length - oldBody.length) + body,
                      );
                    }}
                  />
                )}
              </FormLayout>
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
                setError("Choose a Markdown file smaller than 512 KB.");
                return;
              }
              flushLocal();
              const beforeGeneration = editGeneration.current;
              const beforeImport = editor.current!.state.source;
              setImporting(true);
              try {
                const source = await file.text();
                if (
                  editGeneration.current !== beforeGeneration ||
                  editor.current!.state.source !== beforeImport
                ) {
                  setError(
                    "Your draft changed while the file was opening. Import it again when you are ready.",
                  );
                  return;
                }
                if (!validateEditorialSource(record, source).success)
                  throw new Error();
                resetBuffers();
                editor.current!.edit(source);
                setTab("edit");
                setError("");
                toast({
                  body: "Draft imported. Saving your changes…",
                  uniqueID: "draft-import",
                });
              } catch {
                setError(
                  "That file does not match this record. Your draft was kept.",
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
                      if (!sessionLocked.current) editor.current?.edit(source);
                    }}
                    hidden={tab !== "source"}
                    readOnly={discarded}
                  />
                </Suspense>
              </EditorToolBoundary>
            </div>
          )}
          {!valid && (
            <Banner
              role={validationWarning ? "alert" : "status"}
              status={validationWarning ? "warning" : "info"}
              title={
                parseable
                  ? "Complete the draft details"
                  : "Source needs correction"
              }
              endContent={
                !parseable ? (
                  <Button
                    label="Edit source"
                    onClick={() => setTab("source")}
                  />
                ) : record.kind === "writing" || record.kind === "work" ? (
                  <Button
                    label={
                      invalidInlineField
                        ? `${fieldErrors.get(fieldKey(invalidInlineField)) === "This field is required." ? "Add" : "Check"} ${invalidInlineField.label.toLowerCase()}`
                        : "Check properties"
                    }
                    onClick={completeDraftDetails}
                  />
                ) : undefined
              }
            />
          )}
        </VStack>
        {panel && (
          <RecordPanel
            title={
              panel === "properties"
                ? "Properties"
                : panel === "history"
                  ? "History"
                  : "Publication"
            }
            onClose={() => openPanel(null)}
          >
            {panel === "properties" && !parseable && (
              <Banner
                role="alert"
                status="warning"
                title="Properties need valid source"
                endContent={
                  <Button
                    label="Edit source"
                    onClick={() => setTab("source")}
                  />
                }
              />
            )}
            {panel === "properties" &&
              record.kind === "writing" &&
              parseable && (
                <ArticleSettings
                  disclosure={false}
                  errors={fieldErrors}
                  source={state.source}
                  id={record.id}
                  disabled={discarded}
                  publicUrl={onSite ? publicUrl?.(livePath) : undefined}
                  onChange={(source) => {
                    if (!sessionLocked.current) editor.current?.edit(source);
                  }}
                />
              )}
            {panel === "properties" && record.kind === "work" && parseable && (
              <ProjectSettings
                source={state.source}
                errors={fieldErrors}
                disabled={discarded}
                onChange={(source) => {
                  if (!sessionLocked.current) editor.current?.edit(source);
                }}
              />
            )}
            {panel === "history" && (
              <VStack gap={1}>
                {historyError && (
                  <RecoveryBanner
                    title="Couldn’t load history"
                    onRetry={() => void loadHistory(historyRetryCursor.current)}
                  />
                )}
                {historyLoading && !snapshot.history.length && (
                  <AdminSkeleton kind="history" />
                )}
                {snapshot.history.length > 0 && (
                  <DataTable
                    rows={snapshot.history}
                    rowKey="revision"
                    tableId={`editor-history:${record.kind}:${record.id}`}
                    label="Saved revisions"
                    noun={["revision", "revisions"]}
                    footer={false}
                    interactive={false}
                    columns={[
                      {
                        key: "revision",
                        header: "Revision",
                        render: (revision) => (
                          <button
                            type="button"
                            className="editor-history-compare"
                            aria-label={`Compare revision ${revision.revision}`}
                            aria-expanded={
                              comparedRevision === revision.revision
                            }
                            onClick={() =>
                              setComparedRevision(
                                comparedRevision === revision.revision
                                  ? null
                                  : revision.revision,
                              )
                            }
                          >
                            <Text weight="semibold">r{revision.revision}</Text>
                            <RelativeTime value={revision.updatedAt} />
                          </button>
                        ),
                      },
                      {
                        key: "actions",
                        header: "Actions",
                        width: 104,
                        render: (revision) => (
                          <HStack gap={2} vAlign="center">
                            <IconButton
                              label={`Restore revision ${revision.revision}`}
                              tooltip={`Restore revision ${revision.revision}`}
                              variant="ghost"
                              size="sm"
                              icon={
                                <ArrowCounterClockwiseIcon
                                  weight="regular"
                                  aria-hidden="true"
                                />
                              }
                              isDisabled={discarded}
                              onClick={() => {
                                resetBuffers();
                                editor.current!.edit(revision.source);
                                setTab("edit");
                                toast({
                                  body: `Revision ${revision.revision} restored as a draft.`,
                                  uniqueID: "draft-restore",
                                });
                              }}
                            />
                            <IconButton
                              label={`Download revision ${revision.revision} as Markdown (plaintext)`}
                              tooltip={`Download revision ${revision.revision} as Markdown (plaintext)`}
                              variant="ghost"
                              size="sm"
                              icon={
                                <DownloadSimpleIcon
                                  weight="regular"
                                  aria-hidden="true"
                                />
                              }
                              onClick={() =>
                                downloadSource(
                                  revision.source,
                                  `${record.id}-revision-${revision.revision}.md`,
                                )
                              }
                            />
                          </HStack>
                        ),
                      },
                    ]}
                    renderExpanded={(revision) =>
                      comparedRevision === revision.revision ? (
                        <ReviewChanges
                          label={`Revision ${revision.revision} against your draft`}
                          destination={`Revision ${revision.revision}`}
                          before={state.source}
                          after={revision.source}
                          changes={[
                            {
                              label: "Document source",
                              before: state.source,
                              after: revision.source,
                            },
                          ]}
                        />
                      ) : null
                    }
                  />
                )}
                {snapshot.nextBeforeRevision != null && (
                  <Button
                    label="Load older revisions"
                    variant="ghost"
                    size="sm"
                    isLoading={historyLoading}
                    onClick={() =>
                      void loadHistory(snapshot.nextBeforeRevision ?? undefined)
                    }
                  />
                )}
                {!historyLoading &&
                  !historyError &&
                  snapshot.history.length === 0 && (
                    <StateNotice kind="empty" title="No saved revisions yet" />
                  )}
              </VStack>
            )}
            {panel === "publication" && publication && (
              <PublicationProgress
                onEditIssue={editPublicationIssue}
                publication={publication}
                stale={publicationStale}
              >
                {publicationControls}
              </PublicationProgress>
            )}
            {panel === "publication" && !publication && (
              <StateNotice kind="empty" title="No publication yet" />
            )}
          </RecordPanel>
        )}
        {tab === "publish" && (
          <PublishingReviewPanel
            title="Review changes"
            onClose={() => setTab("edit")}
          >
            <VStack
              gap={4}
              className="editor-review"
              tabIndex={0}
              role="region"
              aria-label="Review details"
            >
              {verifiedPublication(publication) && (
                <Text
                  role="status"
                  className={
                    publication.action === "unpublish"
                      ? undefined
                      : "editor-published-state"
                  }
                >
                  {publication.action === "unpublish"
                    ? "Hidden from website; private draft retained"
                    : `Published${!publishedCurrent ? "; newer changes not published" : ""}`}
                </Text>
              )}
              {baselinePending && (
                <Text role="status">
                  {baselineError
                    ? "Couldn’t refresh the published comparison. Your draft is retained."
                    : "Refreshing published comparison…"}
                </Text>
              )}
              {baselinePending && baselineError && (
                <Button
                  label="Retry comparison"
                  onClick={() => setBaselineRetry((value) => value + 1)}
                />
              )}

              {error && preflightIssues.length > 0 && (
                <PublicationIssues
                  issues={preflightIssues}
                  onEdit={editPublicationIssue}
                  recordTitle={(issue) =>
                    issue.record?.kind === record.kind &&
                    issue.record.id === record.id
                      ? barTitle
                      : undefined
                  }
                />
              )}
              {reviewLoading && <AdminSkeleton kind="preview" />}
              {!reviewedDraft && !reviewLoading && !untouched && (
                <Button
                  label="Retry review"
                  onClick={() => void refreshReview()}
                />
              )}
              <ReviewChanges
                label="Changes"
                destination={`anipotts.com${livePath}`}
                before={reviewedBase?.source ?? snapshot.base.source}
                after={publishedCurrent ? snapshot.base.source : reviewedSource}
                changes={reviewChanges}
              />
              {reviewedDraft && !reviewCurrent && (
                <Banner
                  role="alert"
                  status="warning"
                  title="This review is out of date"
                  endContent={
                    <Button
                      label="Review latest changes"
                      onClick={() => void refreshReview()}
                      isLoading={reviewLoading}
                    />
                  }
                />
              )}
            </VStack>
            <VStack gap={2} className="editor-review-footer">
              <div
                className="editor-review-feedback"
                role="status"
                aria-live="polite"
              >
                <Text
                  type="supporting"
                  color="secondary"
                  id={`${reviewHeadingId}-availability`}
                >
                  {reviewFeedback}
                </Text>
              </div>
              <HStack gap={2} wrap="wrap" className="editor-review-actions">
                <Button
                  size="sm"
                  label={publishedCurrent ? "Published" : "Publish now"}
                  className={
                    publishedCurrent
                      ? "editor-published-action"
                      : "editor-publish-action"
                  }
                  variant={
                    publishUnavailable || publishedCurrent
                      ? "secondary"
                      : "primary"
                  }
                  isDisabled={Boolean(publishUnavailable)}
                  aria-describedby={
                    reviewFeedback
                      ? `${reviewHeadingId}-availability`
                      : undefined
                  }
                  isLoading={publishing}
                  clickAction={publishNow}
                />
                {preflightIssues.length > 0 && (
                  <Button
                    label="Review again"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPreflightIssues([]);
                      setError("");
                      void refreshReview();
                    }}
                  />
                )}
                {needsNewPublicationReview && !preflightIssues.length && (
                  <Button
                    label="Review again"
                    variant="ghost"
                    onClick={() => void refreshReview()}
                  />
                )}
              </HStack>
            </VStack>
          </PublishingReviewPanel>
        )}
      </HStack>
    </VStack>
  );
}
