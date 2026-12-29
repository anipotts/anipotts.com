import {
  ObservabilityWorkspace,
  opsAlertParam,
  opsEntryParam,
} from "../observability/ObservabilityWorkspace";
import type { OpsRoute } from "../../lib/admin-routes";
import type { OpsViews, ViewProps } from "./views";

const draw = ({ route, ops }: ViewProps<OpsRoute>) => (
  <ObservabilityWorkspace
    key={route.view}
    view={route.view}
    entry={route.view === "status" ? opsEntryParam(route.search) : null}
    alert={route.view === "alerts" ? opsAlertParam(route.search) : null}
    {...ops}
  />
);

export const opsViews: OpsViews = {
  status: draw,
  activity: draw,
  alerts: draw,
};
