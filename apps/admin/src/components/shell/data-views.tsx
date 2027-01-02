import { ProjectPickup } from "../overview/ProjectPickup";
import { AdminOverview } from "../overview/AdminOverview";
import { DataWorkspace } from "../data/DataWorkspace";
import { PanelView } from "../data/PanelView";
import { KnowledgeView } from "../data/KnowledgeView";
import type { DataRoute } from "../../lib/data-routes";
import type { DataViews, ViewProps } from "./views";

type ListRoute = Extract<DataRoute, { view: "records" | "sources" }>;

const list = (props: ViewProps<ListRoute>) => (
  <DataWorkspace
    // Each sibling view starts clean; a record within Records is not a new
    // view, so opening one keeps the list's state.
    key={props.route.view}
    route={props.route}
    navigate={props.navigate}
    enabled={props.dataEnabled}
    fixture={props.dataFixture}
    session={props.session}
    fetch={props.fetch}
    ops={props.ops}
  />
);

export const dataViews: DataViews = {
  overview: ({ inventory, ...props }) => (
    <AdminOverview
      content={inventory.snapshot}
      contentLoading={inventory.loading}
      contentFailed={inventory.failed}
      dataEnabled={props.dataEnabled}
      careerEnabled={props.careerEnabled}
      panelsEnabled={props.panelsEnabled}
      knowledgeEnabled={props.knowledgeEnabled}
      dataFixture={props.dataFixture}
      session={props.session}
      panelSession={props.panelSession}
      fetch={props.fetch}
      {...props.ops}
    />
  ),
  pickup: ({ ops }) => <ProjectPickup {...ops} />,
  records: list,
  sources: list,
  health: (props) => (
    <PanelView
      service="health"
      title="Health"
      path="/data/health"
      initialDay={props.route.day}
      enabled={props.dataEnabled && Boolean(props.panelsEnabled)}
      fixture={props.dataFixture?.panels?.health}
      session={props.panelSession}
      fetch={props.fetch}
    />
  ),
  knowledge: (props) => (
    <KnowledgeView
      route={props.route}
      navigate={props.navigate}
      enabled={props.dataEnabled && Boolean(props.knowledgeEnabled)}
      fixture={props.dataFixture?.knowledge}
      wikiFixture={props.dataFixture?.wiki}
      session={props.session}
      fetch={props.fetch}
    />
  ),
};
