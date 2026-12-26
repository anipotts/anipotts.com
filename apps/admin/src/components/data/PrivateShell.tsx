import { AuthReentry } from "../astryx/AuthReentry";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { StateNotice } from "../workspace/Workspace";
import {
  protectedSessionIsLocked,
  watchProtectedSession,
} from "../../lib/protected-admin-json";
import { workspaceReturnPath } from "../../lib/workspace-navigation";
import { moveView, pageTop, settleView } from "../../lib/motion";
import { AdminOverview } from "../overview/AdminOverview";
import { useOverviewInventory } from "../../lib/use-overview-inventory";
import { DataWorkspace, type DataNavigate } from "./DataWorkspace";
import { PANEL_MIN_WIDTH } from "../astryx/SplitView";
import { HealthView } from "./HealthView";
import { KnowledgeView } from "./KnowledgeView";
import type { CatalogRecord } from "../astryx/EditorialApp";
import type { OpsViewProps } from "../astryx/ObservabilityWorkspace";
import { FixtureOriginContext, SAMPLE_ORIGIN } from "../workspace/Workspace";
import type { DataFixture } from "../../lib/data-fixture-reader";
import {
  DATA_VIEW_TITLES,
  dataRoute,
  type DataRoute,
} from "../../lib/data-routes";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import {
  clientNavigate,
  onClientLinkClick,
  registerClientRoutes,
} from "../../lib/client-routes";

type Route = { view: "overview" } | DataRoute;

/** The routes this island draws, or null for a route that needs a document.
 * Every Data view reads in the browser, so each is drawn in place. */
export function shellRoute(
  url: URL,
  { overview }: { overview: boolean },
): Route | null {
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (path === "/") return overview ? { view: "overview" } : null;
  return dataRoute(url);
}

const title = (route: Route) =>
  route.view === "overview" ? "Overview" : DATA_VIEW_TITLES[route.view];

/** A new place starts at the top of the page. */
/**
 * One mounted shell for the overview and Data. Moving between them, or
 * opening a record from the overview, stays in this document, so the private
 * session (module memory, see lib/private-session-store.ts) is never opened
 * twice. The overview is only drawn where the server loaded its Content.
 * The route lives here, with the one history listener.
 */
export function PrivateShell({
  initialPath,
  content,
  contentInventoryUrl,
  dataEnabled,
  healthEnabled = false,
  knowledgeEnabled = false,
  dataFixture,
  session,
  healthSession,
  fetch: fetcher,
  ...ops
}: {
  initialPath: string;
  /** The overview's recent Content; present only when `/` rendered this. */
  content?: CatalogRecord[];
  contentInventoryUrl?: string;
  dataEnabled: boolean;
  /** Health's own reader mode is on (PRIVATE_READER_HEALTH_ENABLED). */
  healthEnabled?: boolean;
  /** Knowledge's entity reads are on (PRIVATE_READER_KNOWLEDGE_ENABLED). */
  knowledgeEnabled?: boolean;
  dataFixture?: DataFixture;
  /** Test seams for the private sessions. */
  session?: PrivateReaderSession;
  healthSession?: PrivateReaderSession;
  fetch?: typeof fetch;
} & OpsViewProps) {
  const [locked, setLocked] = useState(protectedSessionIsLocked);
  const inventory = useOverviewInventory(
    locked ? undefined : contentInventoryUrl,
    fetcher,
  );
  const inactive = useRef(locked);
  const surface = useRef<HTMLDivElement>(null);
  const stopRoutes = useRef<(() => void) | null>(null);
  useEffect(
    () =>
      watchProtectedSession(() => {
        inactive.current = true;
        stopRoutes.current?.();
        stopRoutes.current = null;
        setLocked(true);
      }),
    [],
  );
  const overview = content !== undefined || contentInventoryUrl !== undefined;
  const resolve = useCallback(
    (url: URL) => shellRoute(url, { overview }),
    [overview],
  );
  const [route, setRoute] = useState<Route>(
    () =>
      resolve(new URL(initialPath, "https://admin.invalid")) ?? {
        view: "records",
        id: null,
        kind: "all",
        source: null,
      },
  );
  const previousView = useRef(route.view);
  useLayoutEffect(() => {
    if (previousView.current === route.view) return;
    previousView.current = route.view;
    const heading = surface.current?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [route.view]);
  useEffect(() => {
    if (inactive.current || protectedSessionIsLocked()) return;
    const show = (url: URL, event?: PopStateEvent) => {
      if (inactive.current || protectedSessionIsLocked()) return;
      const next = resolve(url);
      if (!next) return;
      const page = next.view !== previousView.current;
      moveView(
        () => {
          if (inactive.current || protectedSessionIsLocked()) return;
          // Opening a row beside its list keeps the list where it was.
          const beside = !page && window.innerWidth >= PANEL_MIN_WIDTH;
          setRoute(next);
          if (!event && !beside) pageTop();
        },
        { event, page },
      );
      document.title = `${title(next)} | Admin`;
    };
    const unregister = registerClientRoutes({
      handles: (url) =>
        !inactive.current &&
        !protectedSessionIsLocked() &&
        resolve(url) !== null,
      show: (url) => show(url),
    });
    const back = (event: PopStateEvent) =>
      show(new URL(window.location.href), event);
    window.addEventListener("popstate", back);
    const stop = () => {
      unregister();
      window.removeEventListener("popstate", back);
    };
    stopRoutes.current = stop;
    return stop;
  }, [resolve]);
  const navigate = useCallback<DataNavigate>(
    (href, options = {}) => {
      if (inactive.current || protectedSessionIsLocked()) return;
      if (!options.replace) {
        if (!clientNavigate(href)) window.location.assign(href);
        return;
      }
      const url = new URL(href, window.location.href);
      const next = resolve(url);
      if (!next) return window.location.replace(url.href);
      window.history.replaceState(null, "", url.pathname + url.search);
      settleView();
      setRoute(next);
    },
    [resolve],
  );
  if (locked) {
    const path =
      location.pathname === "/"
        ? "/"
        : workspaceReturnPath("data", location.pathname + location.search);
    return (
      <StateNotice
        kind="not-connected"
        title="Session ended"
        action={<AuthReentry href={path} />}
      />
    );
  }
  return (
    <FixtureOriginContext.Provider value={ops.fixtureOrigin ?? SAMPLE_ORIGIN}>
      <div ref={surface} onClick={onClientLinkClick}>
        {route.view === "overview" ? (
          <AdminOverview
            content={inventory.snapshot?.content ?? content ?? []}
            contentInventory={inventory.snapshot?.contentInventory}
            contentActivity={
              contentInventoryUrl
                ? (inventory.snapshot?.contentActivity ?? [])
                : undefined
            }
            activityTruncated={inventory.snapshot?.activityTruncated}
            contentLoading={inventory.loading}
            contentFailed={inventory.failed}
            retryContent={contentInventoryUrl ? inventory.retry : undefined}
            dataEnabled={dataEnabled}
            dataFixture={dataFixture}
            session={session}
            fetch={fetcher}
            {...ops}
          />
        ) : route.view === "health" ? (
          <HealthView
            enabled={dataEnabled && healthEnabled}
            fixture={dataFixture?.health}
            session={healthSession}
            fetch={fetcher}
            ops={ops}
          />
        ) : route.view === "knowledge" ? (
          <KnowledgeView
            route={route}
            navigate={navigate}
            enabled={dataEnabled && knowledgeEnabled}
            fixture={dataFixture?.knowledge}
            wikiFixture={dataFixture?.wiki}
            session={session}
            fetch={fetcher}
          />
        ) : (
          <DataWorkspace
            // Each sibling view starts clean; a record within Records is not
            // a new view, so opening one keeps the list's state.
            key={route.view}
            route={route}
            navigate={navigate}
            enabled={dataEnabled}
            fixture={dataFixture}
            session={session}
            fetch={fetcher}
            ops={ops}
          />
        )}
      </div>
    </FixtureOriginContext.Provider>
  );
}
