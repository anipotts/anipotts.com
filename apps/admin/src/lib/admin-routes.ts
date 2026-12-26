import { DATA_VIEW_TITLES, dataRoute, type DataRoute } from "./data-routes";

const OPS_PATHS = {
  "/observability/status": "status",
  "/observability/activity": "activity",
  "/observability/alerts": "alerts",
} as const;

export type OpsRoute = {
  view: (typeof OPS_PATHS)[keyof typeof OPS_PATHS];
  /** The query, which names the open entry or alert. */
  search: string;
};
export type AdminRoute =
  { view: "overview" } | { view: "career" } | DataRoute | OpsRoute;
export type AdminView = AdminRoute["view"];

export const ADMIN_TITLES: Record<AdminView, string> = {
  overview: "Overview",
  career: "Career",
  status: "Status",
  activity: "Activity",
  alerts: "Alerts",
  ...DATA_VIEW_TITLES,
};

/** The page a URL names among those the app draws in place, or null for one
 * that needs a document of its own, such as Content. */
export function adminRoute(url: URL): AdminRoute | null {
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (path === "/") return { view: "overview" };
  if (path === "/career") return { view: "career" };
  if (Object.hasOwn(OPS_PATHS, path))
    return {
      view: OPS_PATHS[path as keyof typeof OPS_PATHS],
      search: url.search,
    };
  return dataRoute(url);
}
