import type { ReactNode } from "react";
import type { AdminRoute, AdminView } from "../../lib/admin-routes";
import type { AdminAppProps } from "./AdminApp";
import type { useOverviewInventory } from "../../lib/use-overview-inventory";
import type { DataNavigate } from "../data/DataWorkspace";

/**
 * The pages the app can draw, in the three sets their code ships in. A page's
 * own island provides its set with a static import, so the first render never
 * waits. The app loads the other sets once the page is idle, or when a link
 * asks for one first.
 */
export type ViewProps<Route extends AdminRoute = AdminRoute> = Omit<
  AdminAppProps,
  "initialPath"
> & {
  route: Route;
  navigate: DataNavigate;
  inventory: ReturnType<typeof useOverviewInventory>;
};
type Views = {
  [View in AdminView]: (
    props: ViewProps<Extract<AdminRoute, { view: View }>>,
  ) => ReactNode;
};
export type DataViews = Pick<
  Views,
  "overview" | "pickup" | "records" | "sources" | "health" | "knowledge"
>;
export type OpsViews = Pick<Views, "status" | "activity" | "alerts">;
export type CareerViews = Pick<Views, "career" | "step">;

const provided: Partial<Views> = {};

export function provideViews(views: Partial<Views>): void {
  Object.assign(provided, views);
}

const data = () => import("./data-views").then((set) => set.dataViews);
const ops = () => import("./ops-views").then((set) => set.opsViews);
const career = () => import("./career-views").then((set) => set.careerViews);
const loaders: Record<AdminView, () => Promise<Partial<Views>>> = {
  overview: data,
  pickup: data,
  records: data,
  sources: data,
  health: data,
  knowledge: data,
  status: ops,
  activity: ops,
  alerts: ops,
  career,
  step: career,
};

export const viewIsReady = (view: AdminView) => provided[view] !== undefined;

export async function loadView(view: AdminView): Promise<void> {
  if (!viewIsReady(view)) provideViews(await loaders[view]());
}

/** Everything else the app can draw, fetched ahead of the first click. A set
 * that fails here is asked for again when it is needed. */
export function loadOtherViews(): void {
  for (const view of ["records", "status", "career"] as const)
    loadView(view).catch(() => undefined);
}

export function drawView(props: ViewProps): ReactNode {
  const draw = provided[props.route.view] as
    ((props: ViewProps) => ReactNode) | undefined;
  return draw?.(props) ?? null;
}
