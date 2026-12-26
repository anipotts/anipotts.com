import { dataViews } from "../shell/data-views";
import { provideViews } from "../shell/views";

// The island the overview, Records, Sources, Health and the wiki load first.
provideViews(dataViews);
export { AdminApp as PrivateShell } from "../shell/AdminApp";
