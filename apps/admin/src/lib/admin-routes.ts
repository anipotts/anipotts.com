import { topLevelPath } from "./editorial-return-path";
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
  | { view: "overview" }
  | { view: "pickup" }
  | { view: "career" }
  | { view: "step" }
  | DataRoute
  | OpsRoute;
export type AdminView = AdminRoute["view"];

export const ADMIN_TITLES: Record<AdminView, string> = {
  overview: "Overview",
  pickup: "Projects",
  career: "Career",
  step: "Next step",
  status: "Status",
  activity: "Activity",
  alerts: "Alerts",
  ...DATA_VIEW_TITLES,
};

/** The job search's next step, opened. */
export const NEXT_STEP_PATH = "/career?step=next";

/** The page a URL names among those the app draws in place, or null for one
 * that needs a document of its own, such as Content. */
export function adminRoute(url: URL): AdminRoute | null {
  const path = url.pathname.replace(/\/$/, "") || "/";
  switch (topLevelPath(url)) {
    case "/":
      return { view: "overview" };
    case "/projects":
      return { view: "pickup" };
    case "/career":
      return { view: "career" };
    case NEXT_STEP_PATH:
      return { view: "step" };
  }
  if (Object.hasOwn(OPS_PATHS, path))
    return {
      view: OPS_PATHS[path as keyof typeof OPS_PATHS],
      search: url.search,
    };
  return dataRoute(url);
}
