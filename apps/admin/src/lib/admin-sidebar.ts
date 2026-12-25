import { BREAKPOINT_MIN } from "./breakpoints";

/** Saved sidebar choice. The first key is current; the second is read once for
 * people who collapsed the sidebar before the key moved. */
export const SIDEBAR_STORAGE_KEYS = [
  "admin:sidebar-collapsed",
  "editorial:sidebar-collapsed",
] as const;

/** Smaller screens (1023px and below) use the appbar and navigation drawer. From
 * 1024px, the sidebar expands beside the content and keeps the saved choice.
 * Without a choice, it starts as a rail until the full sidebar fits at 1280px. */
export const COMPACT_MAX_WIDTH = BREAKPOINT_MIN.large - 1;
export const FULL_SIDEBAR_MIN_WIDTH = 1280;
export const RAIL_QUERY = `(min-width: ${BREAKPOINT_MIN.large}px) and (max-width: ${FULL_SIDEBAR_MIN_WIDTH - 1}px)`;
export const COMPACT_QUERY = `(max-width: ${COMPACT_MAX_WIDTH}px)`;

export function savedSidebarCollapsed(storage: Pick<Storage, "getItem">) {
  for (const key of SIDEBAR_STORAGE_KEYS) {
    try {
      const value = storage.getItem(key);
      if (value === "true" || value === "false") return value === "true";
    } catch {
      return null;
    }
  }
  return null;
}

/** Whether the sidebar is the collapsed rail at this width. */
export function sidebarRail(
  width: number,
  collapsed: boolean | null,
  inRailRange: boolean,
) {
  if (width <= COMPACT_MAX_WIDTH) return false;
  return collapsed ?? inRailRange;
}

/** The unified sidebar's groups, in the order they are shown. The ids are the
 * workspace ids; the labels live in `workspaces`. */
const SIDEBAR_GROUP_IDS = ["content", "data", "observability"] as const;
export type SidebarGroupId = (typeof SIDEBAR_GROUP_IDS)[number];
export type SidebarGroupsCollapsed = Record<SidebarGroupId, boolean>;
/** Per-viewer preference: which groups the viewer closed. */
export const SIDEBAR_GROUPS_KEY = "admin:sidebar-groups";
export const ALL_GROUPS_OPEN: SidebarGroupsCollapsed = {
  content: false,
  data: false,
  observability: false,
};

/** The workspace that owns a path, or null for the overview and anything
 * outside the three workspaces, which stay workspace-neutral: no group is
 * forced open and the accent is the editorial theme's own. */
export function workspaceForPath(pathname: string): SidebarGroupId | null {
  if (/^\/(?:content|newsletter)(?:\/|$)/.test(pathname)) return "content";
  if (/^\/(?:data|wiki)(?:\/|$)/.test(pathname)) return "data";
  if (/^\/observability(?:\/|$)/.test(pathname)) return "observability";
  return null;
}

/** The ids a choice saved before Life and Operations became Data and
 * Observability used. Read only when the current id is absent; the next toggle
 * saves the current ids alone. */
const EARLIER_GROUP_IDS: Record<SidebarGroupId, string> = {
  content: "content",
  data: "life",
  observability: "operations",
};

/** The saved choice, with the active page's group always open. */
export function sidebarGroupsState(
  raw: string | null,
  active: SidebarGroupId | null,
): SidebarGroupsCollapsed {
  const state = { ...ALL_GROUPS_OPEN };
  try {
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (saved && typeof saved === "object") {
      const choice = saved as Record<string, unknown>;
      for (const id of SIDEBAR_GROUP_IDS)
        state[id] =
          (id in choice ? choice[id] : choice[EARLIER_GROUP_IDS[id]]) === true;
    }
  } catch {
    /* A malformed preference opens every group. */
  }
  if (active) state[active] = false;
  return state;
}

/**
 * Runs before first paint and records the sidebar shape on the root element,
 * so the page lays out with the rail it will keep instead of the server's
 * expanded sidebar. Self-contained, like the theme prepaint, because it is
 * serialized into the document.
 */
export function prepaintAdminSidebar() {
  // Do not introduce nested functions here. Worker bundling can wrap them in
  // name-preservation helpers that would escape into the serialized script.
  let collapsed: boolean | null = null;
  for (const key of [
    "admin:sidebar-collapsed",
    "editorial:sidebar-collapsed",
  ]) {
    let value: string | null = null;
    try {
      value = localStorage.getItem(key);
    } catch {
      break;
    }
    if (value === "true" || value === "false") {
      collapsed = value === "true";
      break;
    }
  }
  // Keep in step with sidebarRail.
  const width = window.innerWidth;
  const rail =
    width <= 1023
      ? false
      : (collapsed ??
        window.matchMedia("(min-width: 1024px) and (max-width: 1279px)")
          .matches);
  document.documentElement.dataset.adminSidebar = rail ? "rail" : "full";
  // Groups the viewer closed, except the active page's group, which always
  // opens. CSS holds these closed until the sidebar hydrates, so a saved
  // choice never shifts the page. Keep in step with sidebarGroupsState,
  // EARLIER_GROUP_IDS and workspaceForPath.
  let closed = "";
  try {
    const raw = localStorage.getItem("admin:sidebar-groups");
    const saved = raw ? JSON.parse(raw) : null;
    const path = (window.location && window.location.pathname) || "/";
    const active = /^\/(?:content|newsletter)(?:\/|$)/.test(path)
      ? "content"
      : /^\/(?:data|wiki)(?:\/|$)/.test(path)
        ? "data"
        : /^\/observability(?:\/|$)/.test(path)
          ? "observability"
          : "";
    if (saved && typeof saved === "object")
      for (const id of ["content", "data", "observability"]) {
        const earlier =
          id === "data" ? "life" : id === "observability" ? "operations" : id;
        if (
          id !== active &&
          (id in saved ? saved[id] : saved[earlier]) === true
        )
          closed = closed ? `${closed} ${id}` : id;
      }
  } catch {
    closed = "";
  }
  if (closed) document.documentElement.dataset.adminNavClosed = closed;
  else delete document.documentElement.dataset.adminNavClosed;
}

export const adminSidebarPrepaintScript = `(${prepaintAdminSidebar.toString()})();`;
