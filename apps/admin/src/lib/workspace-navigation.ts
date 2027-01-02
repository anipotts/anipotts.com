import {
  dataKind,
  dataRecordsHref,
  entityKind,
  knowledgeHref,
  WIKI_PATH,
} from "./data-routes";
import { workspaceForPath } from "./admin-sidebar";
import { safeReturnPath, topLevelPath } from "./editorial-return-path";

export const workspaces = {
  content: { label: "Content", href: "/content/pages" },
  observability: { label: "Observability", href: "/observability/status" },
  data: { label: "Data", href: "/data/records" },
} as const;
export type Workspace = keyof typeof workspaces;

/** Only navigation preferences survive a workspace switch, never private
 * queries, record ids or cursors. */
export function workspaceReturnPath(
  workspace: Workspace,
  value: string,
): string {
  const fallback = workspaces[workspace].href;
  const url = safeReturnPath(value);
  if (!url) return fallback;
  const path = url.pathname;
  if (workspace === "data") {
    if (
      path === WIKI_PATH ||
      path.startsWith(`${WIKI_PATH}/`) ||
      path === "/data/knowledge"
    )
      return knowledgeHref(entityKind(url.searchParams.get("kind")));
    if (!/^\/data\/(?:records|sources|health)$/.test(path)) return fallback;
    // The kind filter is a view, not a record identity.
    return path === "/data/records"
      ? dataRecordsHref(dataKind(url.searchParams.get("kind")))
      : path;
  }
  if (workspace === "content") {
    if (
      !/^\/(content\/(?:pages|recent|writing|projects|resume|new|new-project|(?:home|page|work|writing|projects|workPage|writingPage|systemsPage)\/[a-zA-Z0-9_-]+))$/.test(
        path,
      )
    )
      return fallback;
  } else if (!/^\/observability\/(?:status|activity|alerts)$/.test(path))
    return fallback;
  const params = new URLSearchParams();
  for (const key of ["status", "sort", "view", "panel"])
    if (/^[a-z-]{1,40}$/.test(url.searchParams.get(key) ?? ""))
      params.set(key, url.searchParams.get(key)!);
  return path + (params.size ? `?${params}` : "");
}

/** A locked shell and its page must agree on the safe way back. */
export function reentryPath(url: Location): string {
  const workspace = workspaceForPath(url.pathname);
  if (workspace)
    return workspaceReturnPath(workspace, url.pathname + url.search);
  return topLevelPath(url) ?? "/";
}
