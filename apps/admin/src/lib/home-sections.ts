import { normalizeHomepageSectionOrder } from "@anipotts/content/public/homepage";
import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";

export type HomeSectionId = "intro" | "past_work" | "latest_thoughts";
type HomeData = {
  section_order?: unknown;
  sections?: Partial<Record<HomeSectionId, { visible?: unknown } | null>>;
} | null;

export const HOME_SECTION_NAMES: Record<HomeSectionId, string> = {
  intro: "Introduction",
  past_work: "Work",
  latest_thoughts: "Writing",
};

/** The homepage's sections in the order the site draws them. */
export const homeSectionOrder = (data: unknown): HomeSectionId[] =>
  normalizeHomepageSectionOrder((data as HomeData)?.section_order);

export const homeSectionIsShown = (data: unknown, id: HomeSectionId) =>
  (data as HomeData)?.sections?.[id]?.visible !== false;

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
