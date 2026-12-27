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
import { setSearchReaders } from "../../lib/admin-search-index";
import { moveView, pageTop, settleView } from "../../lib/motion";
import { useOverviewInventory } from "../../lib/use-overview-inventory";
import {
  ADMIN_TITLES,
  adminRoute,
  type AdminRoute,
  type AdminView,
} from "../../lib/admin-routes";
import { workspaceForPath } from "../../lib/admin-sidebar";
import {
  readViewScroll,
  restoreViewScroll,
  type ViewScroll,
} from "../../lib/view-scroll";
import type { DataNavigate } from "../data/DataWorkspace";
import { PANEL_MIN_WIDTH } from "../astryx/SplitView";
import { CareerSnapshotProvider } from "../career/career-snapshot";
import type { OpsViewProps } from "../observability/frame";
import { useHoldOpsSession } from "../hooks/useOpsStatus";
import { FixtureOriginContext, SAMPLE_ORIGIN } from "../workspace/Workspace";
import type { DataFixture } from "../../lib/data-fixture-reader";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import {
  clientNavigate,
  onClientLinkClick,
  registerClientRoutes,
} from "../../lib/client-routes";
import { drawView, loadOtherViews, loadView, viewIsReady } from "./views";

/** Views that read what is open from the URL themselves
 * (observability/selection.ts), so a move within one is theirs to draw. */
const SELF_ROUTED: ReadonlySet<AdminView> = new Set([
  "status",
  "activity",
  "alerts",
  "health",
]);

/** Views that show the job search's next step, from one read. */
const CAREER_VIEWS: ReadonlySet<AdminView> = new Set([
  "overview",
  "career",
  "step",
]);

/** What a page's scroll is kept under. A list and the row it opens can share a
 * path, so the query counts, except where the view moves within itself. */
function placeKey(url: URL, view: AdminView): string {
  return SELF_ROUTED.has(view) ? url.pathname : url.pathname + url.search;
}

/** How long the first page has to itself before the others are fetched. */
const OTHER_VIEWS_MS = 1500;

export type AdminAppProps = {
  initialPath: string;
  contentInventoryUrl?: string;
  dataEnabled: boolean;
  /** Career's own reader mode is on (PRIVATE_READER_CAREER_ENABLED). */
  careerEnabled?: boolean;
  /** Steps can be marked done (PRIVATE_READER_CAREER_WRITE_ENABLED). */
  careerWriteEnabled?: boolean;
  /** The service panels' reader mode is on (PRIVATE_READER_PANELS_ENABLED). */
  panelsEnabled?: boolean;
  /** Knowledge's entity reads are on (PRIVATE_READER_KNOWLEDGE_ENABLED). */
  knowledgeEnabled?: boolean;
  dataFixture?: DataFixture;
  /** Test seams for the private sessions. */
  session?: PrivateReaderSession;
  panelSession?: PrivateReaderSession;
  fetch?: typeof fetch;
  ops: OpsViewProps;
};

/**
 * One mounted app for every page but Content. Moving between them stays in
 * this document, so the private sessions (module memory, see
 * lib/private-session-store.ts and hooks/useOpsStatus.ts) are never opened
 * twice, and Back returns to where the page was scrolled. The route lives
 * here, with the one history listener. Each page loads its own views first
 * (views.ts).
 */
export function AdminApp({
  initialPath,
  contentInventoryUrl,
  dataEnabled,
  careerEnabled,
  careerWriteEnabled,
  panelsEnabled,
  knowledgeEnabled,
  dataFixture,
  session,
  panelSession,
  fetch: fetcher,
  ...ops
}: Omit<AdminAppProps, "ops"> & OpsViewProps) {
  const [locked, setLocked] = useState(protectedSessionIsLocked);
  useHoldOpsSession(!locked);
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
  const [route, setRoute] = useState<AdminRoute>(
    () =>
      adminRoute(new URL(initialPath, "https://admin.invalid")) ?? {
        view: "records",
        id: null,
        kind: "all",
        source: null,
      },
  );
  useEffect(() => {
    setSearchReaders({ fixture: dataFixture, session, fetch: fetcher });
    return () => setSearchReaders({});
  }, [dataFixture, session, fetcher]);
  // Content is read once the overview is first shown, then kept.
  const [overviewShown, setOverviewShown] = useState(route.view === "overview");
  if (route.view === "overview" && !overviewShown) setOverviewShown(true);
  const inventory = useOverviewInventory(
    locked || !overviewShown ? undefined : contentInventoryUrl,
    fetcher,
  );
  useEffect(() => {
    if (locked) return;
    const timer = setTimeout(loadOtherViews, OTHER_VIEWS_MS);
    return () => clearTimeout(timer);
  }, [locked]);
  // Where each page was left (placeKey), in memory only.
  const places = useRef(new Map<string, ViewScroll>());
  const shownPlace = useRef(
    placeKey(new URL(initialPath, "https://admin.invalid"), route.view),
  );
  const returning = useRef<ViewScroll | null>(null);
  const stopRestoring = useRef<(() => void) | null>(null);
  // Runs in the same commit as the page it scrolls, so the picture the motion
  // takes of the new page is already in place.
  useLayoutEffect(() => {
    const to = returning.current;
    if (!to) return;
    returning.current = null;
    stopRestoring.current = restoreViewScroll(to);
  }, [route]);
  useEffect(() => () => stopRestoring.current?.(), []);
  // A page left for a while reads again on return, from its loading layout,
  // and comes back to where it was. Safari would otherwise start at the top.
  useEffect(() => {
    let left: ViewScroll | null = null;
    const change = () => {
      if (document.hidden) {
        stopRestoring.current?.();
        left = readViewScroll();
      } else if (left && !inactive.current) {
        stopRestoring.current = restoreViewScroll(left, { hold: true });
        left = null;
      }
    };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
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
    let latest = 0;
    const show = (url: URL, event?: PopStateEvent) => {
      if (inactive.current || protectedSessionIsLocked()) return;
      const next = adminRoute(url);
      if (!next) return;
      const turn = ++latest;
      if (!viewIsReady(next.view)) {
        // Its code is still on the way. If that fails, as it does after a
        // release replaced the files, the document loads the page instead.
        loadView(next.view).then(
          () => turn === latest && show(url, event),
          () => turn === latest && window.location.reload(),
        );
        return;
      }
      const page = next.view !== previousView.current;
      document.title = `${ADMIN_TITLES[next.view]} | Admin`;
      if (!page && SELF_ROUTED.has(next.view)) {
        if (!event && !url.search) pageTop();
        // A view still waiting for its data opens from the route instead.
        setRoute(next);
        return;
      }
      stopRestoring.current?.();
      places.current.set(shownPlace.current, readViewScroll());
      shownPlace.current = placeKey(url, next.view);
      const place = event && places.current.get(shownPlace.current);
      moveView(
        () => {
          if (inactive.current || protectedSessionIsLocked()) return;
          // Opening a row beside its list keeps the list where it was.
          const beside = !page && window.innerWidth >= PANEL_MIN_WIDTH;
          if (place && !beside) returning.current = place;
          else if (!beside && (page || !event)) pageTop();
          setRoute(next);
        },
        {
          event,
          page,
          card:
            CAREER_VIEWS.has(previousView.current) &&
            CAREER_VIEWS.has(next.view),
        },
      );
    };
    const unregister = registerClientRoutes({
      handles: (url) =>
        !inactive.current &&
        !protectedSessionIsLocked() &&
        adminRoute(url) !== null,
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
  }, []);
  const navigate = useCallback<DataNavigate>((href, options = {}) => {
    if (inactive.current || protectedSessionIsLocked()) return;
    if (!options.replace) {
      if (!clientNavigate(href)) window.location.assign(href);
      return;
    }
    const url = new URL(href, window.location.href);
    const next = adminRoute(url);
    if (!next) return window.location.replace(url.href);
    window.history.replaceState(null, "", url.pathname + url.search);
    shownPlace.current = placeKey(url, next.view);
    settleView();
    setRoute(next);
  }, []);
  if (locked) {
    const { pathname, search } = window.location;
    const workspace = workspaceForPath(pathname);
    const path = workspace
      ? workspaceReturnPath(workspace, pathname + search)
      : pathname;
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
      <CareerSnapshotProvider
        enabled={careerEnabled ?? false}
        marks={careerWriteEnabled ?? false}
        wanted={CAREER_VIEWS.has(route.view)}
      >
        <div ref={surface} onClick={onClientLinkClick}>
          {drawView({
            route,
            navigate,
            inventory,
            contentInventoryUrl,
            dataEnabled,
            careerEnabled,
            panelsEnabled,
            knowledgeEnabled,
            dataFixture,
            session,
            panelSession,
            fetch: fetcher,
            ops,
          })}
        </div>
      </CareerSnapshotProvider>
    </FixtureOriginContext.Provider>
  );
}
