import { careerViews } from "./career-views";
import { provideViews } from "./views";

// The island Career loads first.
provideViews(careerViews);
export { AdminApp as CareerShell } from "./AdminApp";
