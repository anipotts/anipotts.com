import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import { homeSectionOrder, type HomeSectionId } from "./home-sections";

/** Work and Writing trade places; the introduction keeps its own. */
export function swapHomeSections(source: string): string {
  const trade: Record<HomeSectionId, HomeSectionId> = {
    intro: "intro",
    past_work: "latest_thoughts",
    latest_thoughts: "past_work",
  };
  return setEditorialField(
    source,
    ["section_order"],
    homeSectionOrder(parseEditorialSource(source).data).map((id) => trade[id]),
  );
}
