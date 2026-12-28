import { normalizeHomepageSectionOrder } from "@anipotts/content/public/home-order";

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
