import { CareerWorkspace } from "../career/CareerWorkspace";
import type { CareerViews } from "./views";

export const careerViews: CareerViews = {
  career: ({ careerEnabled = false }) => (
    <CareerWorkspace enabled={careerEnabled} />
  ),
};
