import { opsViews } from "./ops-views";
import { provideViews } from "./views";

// The island Status, Activity and Alerts load first.
provideViews(opsViews);
export { AdminApp as ObservabilityShell } from "./AdminApp";
