import { RecoveryUnlock } from "./RecoveryUnlock";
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
import { ContentLibrary, RecordStatus } from "./ContentLibrary";
export { matchingRecords, recentlyUpdated } from "./ContentLibrary";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { adminThemeIcons } from "./adminThemeIcons";

const LIBRARY_NAMES = {
  recent: "Recent content",
  website: "Pages",
  writing: "Writing",
  work: "Projects",
  newsletter: "Newsletter",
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
export type Review = {
  back: string;
  repositorySource?: string;
  status: string;
  publicUrl?: string | null;
  metadata?: string[];
  summary?: string;
  media?: { src: string; alt: string; kind: string } | null;
  sections?: { heading: string; paragraphs: string[]; items?: string[] }[];
  fields?: unknown;
  contentFields?: unknown;
  claims?: unknown;
  sources?: unknown;
  updated?: CatalogRecord["updated"];
};
export type EditorialAppProps = {
  title: string;
  searchEntries?: AdminSearchResult[];
  knowledgeEnabled?: boolean;
  area: "content" | "newsletter";
  localPreview: boolean;
  localOwner?: boolean;
  siteUrl: string;
  initialMode?: ThemePreference;
  homepageWritingOptions?: { slug: string; title: string; status: string }[];
  groups?: CatalogGroup[];
  selectedGroup?: string;
  librarySearch?: string;
  review?: Review;
  inventoryError?: boolean;
  inventoryStatus?: EditorialInventoryStatus;
  newWriting?: boolean;
  newProject?: boolean;
  recoveryScope?: string;
  /** The document was opened with `?legacyRecovery=1`. The server reads it, so
   * the first client render matches and later URL changes cannot flip it. */
  legacyRecovery?: boolean;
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
      groups.map((group) => [group.name, group.records.length]),
    );
  if (!entries) return undefined;
  const counts: Record<string, number> = {
    website: 0,
    writing: 0,
    work: 0,
    newsletter: 0,
  };
  for (const entry of entries) {
    if (entry.domain !== "content") continue;
    const id =
      entry.kind === "projects"
        ? "work"
        : entry.kind === "writing" || entry.kind === "newsletter"
          ? entry.kind
          : "website";
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** The library a URL shows in place: its group, name and area. */
function libraryShown(url: URL) {
  // `/content` and `/newsletter` are redirects, never drawn in place.
  if (url.pathname === "/content" || url.pathname === "/newsletter")
    return null;
  const group = libraryGroupForPath(url.pathname);
  if (!group || !Object.hasOwn(LIBRARY_NAMES, group)) return null;
  return {
    selectedGroup: group,
    title: LIBRARY_NAMES[group as keyof typeof LIBRARY_NAMES],
    area:
      group === "newsletter" ? ("newsletter" as const) : ("content" as const),
  };
}

export function EditorialApp({
  title: pageTitle,
  area: pageArea,
  localPreview,
  localOwner = false,
  siteUrl,
  initialMode = "light",
  searchEntries,
  knowledgeEnabled = false,
  groups,
  selectedGroup: pageGroup,
  librarySearch,
  review,
  editHome,
  newWriting,
  newProject,
  recoveryScope,
  legacyRecovery = false,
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
  const { title, area, selectedGroup } = shown ?? {
    title: pageTitle,
    area: pageArea,
    selectedGroup: pageGroup,
  };
  const checkingContent = area === "content";
  const publicationUnavailable =
    checkingContent && inventoryStatus?.published === "unavailable";
  const draftsUnavailable = Boolean(
    checkingContent &&
    (inventoryError ||
      (inventoryStatus?.drafts && inventoryStatus.drafts !== "ready")),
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
  // A draft created in this document is new writing, never a rescued record.
  const rescueRecord = legacyRecovery && !created;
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
    area === "newsletter"
      ? "newsletter"
      : recordKind === "writing" || recordKind === "work"
        ? recordKind
        : selectedGroup === "writing" || selectedGroup === "work"
          ? selectedGroup
          : "website";
  const back = {
    href: libraryBack ?? review?.back ?? libraryPaths[library],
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
        area={area}
        selectedGroup={selectedGroup}
        recordKind={recordKind}
        mode={mode}
        changeTheme={changeTheme}
        localPreview={localPreview}
        localOwner={localOwner}
        searchEntries={inventoryView.searchEntries}
        knowledgeEnabled={knowledgeEnabled}
        groupCounts={navigationCounts(
          inventoryView.groups,
          inventoryView.searchEntries,
        )}
        recordPage={recordPage || (Boolean(review) && !hideHeader)}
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
            {!hideHeader && review && !editHome && !editorRecord && (
              <EditorActionBar back={back} title={title} />
            )}
            {!hideHeader &&
              !groups &&
              !review &&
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
              <RecoveryUnlock scope={recoveryScope} enabled={legacyRecovery}>
                <NewWriting
                  legacyRecovery={legacyRecovery}
                  recoveryScope={recoveryScope}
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
              </RecoveryUnlock>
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
                area={area}
              />
            )}
            {(editHome || openRecord) && (
              <RecoveryUnlock scope={recoveryScope} enabled={rescueRecord}>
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
                      legacyRecovery={rescueRecord}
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
              </RecoveryUnlock>
            )}
            {review && !editHome && !editorRecord && (
              <>
                <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
                  <HStack gap={3} vAlign="center" wrap="wrap">
                    <RecordStatus status={review.status} />
                    {review.updated && (
                      <Text type="supporting" color="secondary">
                        Updated <RelativeTime value={review.updated.at} />
                      </Text>
                    )}
                  </HStack>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    {review.publicUrl && (
                      <Button
                        label="View published page"
                        href={themedUrl(review.publicUrl, mode)}
                      />
                    )}
                    {review.repositorySource && (
                      <Button
                        label="Open repository draft"
                        href={review.repositorySource}
                      />
                    )}
                  </HStack>
                </HStack>
                {review.metadata?.filter(Boolean).map((value, i) => (
                  <Text key={i} color="secondary">
                    {value}
                  </Text>
                ))}
                <Card padding={5} className="editorial-review-card">
                  <VStack gap={5} className="editorial-prose">
                    {review.summary && <Text as="p">{review.summary}</Text>}
                    {review.media &&
                      (review.media.kind === "video" ? (
                        <video
                          controls
                          preload="metadata"
                          src={review.media.src}
                          aria-label={review.media.alt}
                        />
                      ) : (
                        <img src={review.media.src} alt={review.media.alt} />
                      ))}
                    {review.sections?.map((section, i) => (
                      <VStack gap={3} key={i}>
                        {section.heading && (
                          <Heading level={2}>{section.heading}</Heading>
                        )}
                        {section.paragraphs.map((paragraph, j) => (
                          <Text as="p" key={j}>
                            {paragraph}
                          </Text>
                        ))}
                        {section.items && (
                          <ul>
                            {section.items.map((item, j) => (
                              <li key={j}>
                                <Text>{item}</Text>
                              </li>
                            ))}
                          </ul>
                        )}
                      </VStack>
                    ))}
                    {review.contentFields != null && (
                      <Fields value={review.contentFields} />
                    )}
                    {children}
                  </VStack>
                </Card>
                <CollapsibleGroup type="multiple" density="balanced">
                  {review.claims != null && (
                    <Collapsible value="claims" trigger="Claims to review">
                      <Fields value={review.claims} />
                    </Collapsible>
                  )}
                  {review.sources != null && (
                    <Collapsible value="sources" trigger="Sources">
                      <Fields value={review.sources} />
                    </Collapsible>
                  )}
                  {review.fields != null && (
                    <Collapsible value="details" trigger="Details">
                      <Fields value={review.fields} />
                    </Collapsible>
                  )}
                </CollapsibleGroup>
              </>
            )}
            {!groups &&
              !review &&
              !newWriting &&
              !newProject &&
              !editorRecord &&
              !editHome &&
              (children || (
                <EmptyState
                  title={title}
                  headingLevel={1}
                  actions={
                    <Button
                      label={
                        area === "newsletter" ? "Back to drafts" : back.label
                      }
                      href={libraryPaths[library]}
                    />
                  }
                />
              ))}
          </VStack>
        </AdminUIProvider>
      </EditorialWorkspaceShell>
    </Theme>
  );
}

function Fields({ value }: { value: unknown }): ReactNode {
  if (typeof value === "boolean")
    return <Token size="sm" label={value ? "Enabled" : "Disabled"} />;
  if (value instanceof Date)
    return <Timestamp value={value.toISOString()} format="date" />;
  if (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item.length <= 64)
  )
    return (
      <HStack gap={2} wrap="wrap">
        {value.map((item, index) => (
          <Token key={index} size="sm" label={item} />
        ))}
      </HStack>
    );
  if (Array.isArray(value))
    return (
      <CollapsibleGroup type="multiple" density="balanced">
        {value.map((item, index) =>
          item &&
          typeof item === "object" &&
          (typeof item.label === "string" || typeof item.title === "string") ? (
            <Collapsible
              key={index}
              value={String(index)}
              trigger={item.label ?? item.title}
            >
              <VStack padding={3}>
                <Fields
                  value={Object.fromEntries(
                    Object.entries(item).filter(
                      ([key]) => !["id", "label", "title"].includes(key),
                    ),
                  )}
                />
              </VStack>
            </Collapsible>
          ) : (
            <Fields key={index} value={item} />
          ),
        )}
      </CollapsibleGroup>
    );
  if (value && typeof value === "object")
    return (
      <CollapsibleGroup type="multiple" density="balanced">
        {Object.entries(value)
          .filter(
            ([, item]) =>
              item != null && (!Array.isArray(item) || item.length > 0),
          )
          .map(([key, item]) =>
            item && typeof item === "object" && !(item instanceof Date) ? (
              <Collapsible
                key={key}
                value={key}
                trigger={key
                  .replaceAll("_", " ")
                  .replace(/^./, (letter) => letter.toUpperCase())}
              >
                <VStack gap={3} padding={3}>
                  <Fields value={item} />
                </VStack>
              </Collapsible>
            ) : (
              <DefinitionList
                key={key}
                items={[
                  [
                    key
                      .replaceAll("_", " ")
                      .replace(/^./, (letter) => letter.toUpperCase()),
                    <Fields key="value" value={item} />,
                  ],
                ]}
              />
            ),
          )}
      </CollapsibleGroup>
    );
  return (
    <Text color="secondary">{value == null ? "Not set" : String(value)}</Text>
  );
}
