import { AdminUIProvider } from "../workspace/AdminUI";
import { AuthReentry } from "./AuthReentry";
import {
  protectedSessionIsLocked,
  watchProtectedSession,
} from "../../lib/protected-admin-json";
import { editorialReturnPath } from "../../lib/editorial-return-path";
import {
  libraryGroupForPath,
  libraryPaths,
  libraryReturnPath,
} from "../../lib/content-library-state";
import { registerClientRoutes } from "../../lib/client-routes";
import { moveView, pageTop } from "../../lib/motion";
import {
  DefinitionList,
  InlineNotice,
  RelativeTime,
  WorkspacePage,
} from "../workspace/Workspace";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import {
  RECORD_CREATED_EVENT,
  RECORD_SAVED_EVENT,
  createInventoryView,
  applyEditorialRecordCreated,
  applyEditorialRecordSaved,
} from "../../lib/editorial-inventory-events";
import { startEditorialInventoryRelay } from "../../lib/editorial-inventory-relay";
import { NewWriting } from "./NewWriting";
import React, { useEffect, useRef, useState, type ReactNode } from "react";
const HomeEditor = React.lazy(() =>
  import("./HomeEditor").then((module) => ({ default: module.HomeEditor })),
);
import {
  savedTheme,
  saveTheme,
  themedUrl,
  type ThemePreference,
} from "../../lib/admin-theme";
import { Theme } from "@astryxdesign/core/theme";
import { editorialTheme } from "../../themes/editorial.js";
import { EditorialWorkspaceShell } from "./EditorialWorkspaceShell";
import { Button } from "@astryxdesign/core/Button";
import { Token } from "@astryxdesign/core/Token";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import { EditorActionBar } from "./EditorActionBar";
import { Timestamp } from "@astryxdesign/core/Timestamp";
import { editorialFields } from "../../lib/editorial-fields";
import { AdminSkeleton, EditorLoadingBoundary } from "./AdminFeedback";
import type { AdminSearchResult } from "../../data/admin-search";
import type { EditorialInventoryStatus } from "../../lib/editorial-inventory-projection";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { ContentLibrary } from "./ContentLibrary";
export { matchingRecords, recentlyUpdated } from "./ContentLibrary";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { adminThemeIcons } from "./adminThemeIcons";

const LIBRARY_NAMES = {
  recent: "Recent content",
  website: "Pages",
  writing: "Writing",
  work: "Projects",
} as const;

// The library owns the theme. Only the icons used by this interface differ.
const theme = { ...editorialTheme, icons: adminThemeIcons };

export type CatalogRecord = {
  title: string;
  href: string;
  status: string;
  summary?: string;
  section?: string;
  collection?: string;
  id?: string;
  publishedSlug?: string;
  projectIdentity?: import("../../lib/project-identity").ProjectRecordIdentity;
  changesPending?: boolean;
  changedFields?: string[];
  privateRevision?: number;
  privateUpdatedAt?: string;
  publishedUpdated?: {
    at: string;
    source: "git" | "local" | "private" | "cms" | "hidden";
  };
  intendedVisibility?: string;
  capabilities?: {
    editable: boolean;
    previewable: boolean;
    reviewOnly: boolean;
  };
  updated?: {
    at: string;
    source: "git" | "local" | "private" | "cms" | "hidden";
  };
};
export type CatalogGroup = {
  name: string;
  href: string;
  records: CatalogRecord[];
};
export type EditorialAppProps = {
  title: string;
  searchEntries?: AdminSearchResult[];
  knowledgeEnabled?: boolean;
  localPreview: boolean;
  localOwner?: boolean;
  siteUrl: string;
  initialMode?: ThemePreference;
  homepageWritingOptions?: { slug: string; title: string; status: string }[];
  groups?: CatalogGroup[];
  selectedGroup?: string;
  librarySearch?: string;
  inventoryError?: boolean;
  inventoryStatus?: EditorialInventoryStatus;
  newWriting?: boolean;
  newProject?: boolean;
  editHome?: boolean;
  editorRecord?: import("@anipotts/content/editorial/record").EditorialRecord;
  /** The slotted page content supplies its own primary heading. */
  hideHeader?: boolean;
  children?: ReactNode;
};

/** Record counts for the Content items in the sidebar, on every Content
 * route: from the libraries when the page has them, otherwise from the
 * inventory's search entries, which every Content page carries. */
function navigationCounts(
  groups?: CatalogGroup[],
  entries?: AdminSearchResult[],
): Record<string, number> | undefined {
  if (groups)
    return Object.fromEntries(
      groups.map((group) => [
        group.name,
        group.records.filter((record) => record.status !== "deleted").length,
      ]),
    );
  if (!entries) return undefined;
  const counts: Record<string, number> = {
    website: 0,
    writing: 0,
    work: 0,
  };
  for (const entry of entries) {
    if (entry.domain !== "content") continue;
    const id =
      entry.kind === "projects"
        ? "work"
        : entry.kind === "writing"
          ? "writing"
          : "website";
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** The library a URL shows in place: its group and name. */
function libraryShown(url: URL) {
  // `/content` is a redirect, never drawn in place.
  if (url.pathname === "/content") return null;
  const group = libraryGroupForPath(url.pathname);
  if (!group || !Object.hasOwn(LIBRARY_NAMES, group)) return null;
  return {
    selectedGroup: group,
    title: LIBRARY_NAMES[group as keyof typeof LIBRARY_NAMES],
  };
}

export function EditorialApp({
  title: pageTitle,
  localPreview,
  localOwner = false,
  siteUrl,
  initialMode = "light",
  searchEntries,
  knowledgeEnabled = false,
  groups,
  selectedGroup: pageGroup,
  librarySearch,
  editHome,
  newWriting,
  newProject,
  inventoryError,
  inventoryStatus,
  homepageWritingOptions,
  editorRecord,
  hideHeader = false,
  children,
}: EditorialAppProps) {
  const sessionLocked = useRef(protectedSessionIsLocked());
  const [locked, setLocked] = useState(protectedSessionIsLocked);
  const editorReady = useRef(false);
  const [retainEditor, setRetainEditor] = useState(false);
  const stopRoutes = useRef<(() => void) | null>(null);
  const stopInventory = useRef<(() => void) | null>(null);
  // A library page holds every library's records, so moving between
  // libraries draws in place instead of loading a document.
  const [shown, setShown] = useState<ReturnType<typeof libraryShown>>(null);
  const { title, selectedGroup } = shown ?? {
    title: pageTitle,
    selectedGroup: pageGroup,
  };
  const publicationUnavailable = inventoryStatus?.published === "unavailable";
  const draftsUnavailable = Boolean(
    inventoryError ||
    (inventoryStatus?.drafts && inventoryStatus.drafts !== "ready"),
  );
  const inventoryWarning =
    publicationUnavailable && draftsUnavailable
      ? "Published content and private drafts couldn’t be loaded"
      : publicationUnavailable
        ? "Published content couldn’t be loaded"
        : draftsUnavailable
          ? inventoryStatus?.drafts === "partial" && !inventoryError
            ? "Some private drafts couldn’t be loaded"
            : "Private drafts couldn’t be loaded"
          : null;
  useEffect(() => {
    if (!groups || sessionLocked.current) return;
    const show = (url: URL, event?: PopStateEvent) => {
      if (sessionLocked.current) return;
      const next = libraryShown(url);
      if (!next) return;
      moveView(
        () => {
          if (sessionLocked.current) return;
          setShown(next);
          if (!event) pageTop();
        },
        { event, page: true },
      );
      document.title = `${next.title} | Admin`;
      // The shell's library links follow the page's own query and ordering.
      window.dispatchEvent(new Event("editorial:library-state"));
    };
    const unregister = registerClientRoutes({
      handles: (url) => libraryShown(url) !== null,
      show: (url) => show(url),
    });
    const back = (event: PopStateEvent) =>
      show(new URL(window.location.href), event);
    const stop = () => {
      unregister();
      window.removeEventListener("popstate", back);
    };
    stopRoutes.current = stop;
    window.addEventListener("popstate", back);
    return stop;
  }, [groups]);
  const [libraryBack, setLibraryBack] = useState<string | null>(null);
  useEffect(() => {
    const returnTo = new URLSearchParams(window.location.search).get(
      "returnTo",
    );
    setLibraryBack(returnTo ? libraryReturnPath(returnTo) : null);
  }, []);
  const [mode, setMode] = useState<ThemePreference>(initialMode);
  const [inventoryView, setInventoryView] = useState(() =>
    createInventoryView(
      sessionLocked.current ? undefined : groups,
      sessionLocked.current ? [] : searchEntries,
    ),
  );
  useEffect(() => {
    if (!sessionLocked.current)
      setInventoryView(createInventoryView(groups, searchEntries));
  }, [groups, searchEntries]);
  useEffect(() => {
    if (sessionLocked.current) return;
    const saved = (event: Event) => {
      if (!sessionLocked.current && event instanceof CustomEvent)
        setInventoryView((current) =>
          applyEditorialRecordSaved(current, event.detail),
        );
    };
    const created = (event: Event) => {
      if (!sessionLocked.current && event instanceof CustomEvent)
        setInventoryView((current) =>
          applyEditorialRecordCreated(current, event.detail),
        );
    };
    window.addEventListener(RECORD_SAVED_EVENT, saved);
    window.addEventListener(RECORD_CREATED_EVENT, created);
    const stopRelay = startEditorialInventoryRelay();
    const stop = () => {
      stopRelay();
      window.removeEventListener(RECORD_SAVED_EVENT, saved);
      window.removeEventListener(RECORD_CREATED_EVENT, created);
    };
    stopInventory.current = stop;
    return stop;
  }, []);

  // A new draft opens in place: the create surface becomes its editor.
  const [created, setCreated] = useState<{
    kind: "writing" | "work";
    id: string;
  } | null>(null);
  useEffect(
    () =>
      watchProtectedSession((reason) => {
        sessionLocked.current = true;
        stopRoutes.current?.();
        stopRoutes.current = null;
        stopInventory.current?.();
        stopInventory.current = null;
        setInventoryView(createInventoryView(undefined, []));
        setShown(null);
        const keepEditor =
          reason !== "logout" &&
          (editorReady.current ||
            Boolean((newWriting || newProject) && !created));
        setRetainEditor(keepEditor);
        if (!keepEditor) setCreated(null);
        setLibraryBack(null);
        setLocked(true);
        document.title = "Content | Admin";
      }),
    [newWriting, newProject, created],
  );
  const openRecord = editorRecord ?? created ?? undefined;
  const recordKind =
    openRecord?.kind ??
    (newProject
      ? "work"
      : newWriting
        ? "writing"
        : editHome
          ? "home"
          : undefined);
  const recordPage = Boolean(
    editorRecord || editHome || newWriting || newProject,
  );
  const library =
    recordKind === "writing" || recordKind === "work"
      ? recordKind
      : selectedGroup === "writing" || selectedGroup === "work"
        ? selectedGroup
        : "website";
  const back = {
    href: libraryBack ?? libraryPaths[library],
    label:
      libraryBack?.split("?")[0] === "/content/recent"
        ? "Back to recent content"
        : `Back to ${LIBRARY_NAMES[library]}`,
  };
  const comparisonSiteUrl = localPreview ? "https://anipotts.com/" : siteUrl;
  useEffect(() => setMode(savedTheme()), []);
  function changeTheme(next: ThemePreference) {
    moveView(() => {
      setMode(next);
      saveTheme(next);
    });
  }
  if (locked && !retainEditor)
    return (
      <Theme theme={theme} mode={mode}>
        <VStack gap={3}>
          <Heading level={1}>Session ended</Heading>
          <AuthReentry
            href={editorialReturnPath(location.pathname + location.search)}
          />
        </VStack>
      </Theme>
    );
  return (
    <Theme theme={theme} mode={mode}>
      <EditorialWorkspaceShell
        siteUrl={siteUrl}
        selectedGroup={selectedGroup}
        recordKind={recordKind}
        mode={mode}
        changeTheme={changeTheme}
        localPreview={localPreview}
        localOwner={localOwner}
        searchEntries={inventoryView.searchEntries}
        knowledgeEnabled={knowledgeEnabled}
        groupCounts={
          // Without the published records a count would read as zero.
          publicationUnavailable
            ? undefined
            : navigationCounts(
                inventoryView.groups,
                inventoryView.searchEntries,
              )
        }
        recordPage={recordPage}
      >
        <AdminUIProvider
          enabled={
            library === "writing" ||
            library === "work" ||
            // "website" is also the fallback for a surface that is no library.
            (library === "website" &&
              (selectedGroup === "website" ||
                Boolean(groups || editHome || editorRecord)))
          }
          mode={mode}
        >
          <VStack
            gap={editorRecord ? 4 : 6}
            className={`editorial-content${groups ? " editorial-library-page" : ""}${recordPage ? " writing-content" : ""}`}
          >
            {!hideHeader &&
              !groups &&
              !editorRecord &&
              !editHome &&
              !newWriting &&
              !newProject &&
              children && <WorkspacePage title={title} />}
            {inventoryWarning && (
              <InlineNotice
                tone="warning"
                title={inventoryWarning}
                action={
                  <IconButton
                    label="Reload"
                    tooltip="Reload"
                    size="sm"
                    variant="ghost"
                    icon={
                      <ArrowClockwiseIcon weight="regular" aria-hidden="true" />
                    }
                    onClick={() => window.location.reload()}
                  />
                }
              />
            )}
            {(newWriting || newProject) && !created && (
              <NewWriting
                recordKind={newProject ? "work" : "writing"}
                back={back}
                onCreated={(record) => {
                  window.history.replaceState(
                    window.history.state,
                    "",
                    `/content/${record.kind === "work" ? "projects" : "writing"}/${record.id}`,
                  );
                  setCreated(record);
                }}
              />
            )}
            {groups && (
              <ContentLibrary
                siteUrl={siteUrl}
                title={title}
                groups={inventoryView.groups ?? groups}
                selectedGroup={selectedGroup}
                initialSearch={librarySearch}
                inventoryError={publicationUnavailable || draftsUnavailable}
                draftInventoryError={draftsUnavailable}
              />
            )}
            {(editHome || openRecord) && (
              <EditorLoadingBoundary
                key={`${openRecord?.kind ?? "page"}:${openRecord?.id ?? "home"}`}
              >
                <React.Suspense
                  fallback={
                    <VStack gap={3} className="editor-workspace">
                      <EditorActionBar back={back} title={title} />
                      <AdminSkeleton
                        announce={false}
                        fields={editorialFields(
                          openRecord ?? { kind: "page", id: "home" },
                        )}
                      />
                    </VStack>
                  }
                >
                  <HomeEditor
                    onReady={() => {
                      editorReady.current = true;
                    }}
                    pageTitle={
                      openRecord?.kind === "writing" ||
                      openRecord?.kind === "work"
                        ? undefined
                        : title
                    }
                    back={back}
                    publicUrl={(path) =>
                      themedUrl(new URL(path, comparisonSiteUrl).href, mode)
                    }
                    homepageWritingOptions={homepageWritingOptions}
                    localPreview={localPreview}
                    key={openRecord?.id ?? "home"}
                    record={openRecord ?? { kind: "page", id: "home" }}
                    autoFocus={Boolean(created)}
                  />
                </React.Suspense>
              </EditorLoadingBoundary>
            )}
            {!groups &&
              !newWriting &&
              !newProject &&
              !editorRecord &&
              !editHome &&
              (children || (
                <EmptyState
                  title={title}
                  headingLevel={1}
                  actions={
                    <Button label={back.label} href={libraryPaths[library]} />
                  }
                />
              ))}
          </VStack>
        </AdminUIProvider>
      </EditorialWorkspaceShell>
    </Theme>
  );
}
