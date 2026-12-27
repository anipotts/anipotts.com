import { CareerWorkspace } from "../career/CareerWorkspace";
import { StepPage } from "../career/StepPage";
import type { CareerViews } from "./views";

export const careerViews: CareerViews = {
  career: ({ careerEnabled = false }) => (
    <CareerWorkspace enabled={careerEnabled} />
  ),
  step: ({ careerEnabled = false }) => <StepPage enabled={careerEnabled} />,
};
