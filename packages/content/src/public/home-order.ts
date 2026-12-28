import type { HomepageContent } from "@anipotts/types";

type SectionId = HomepageContent["section_order"][number];

const sections: readonly SectionId[] = [
  "intro",
  "past_work",
  "latest_thoughts",
];

/** The homepage's sections in the asked order: each known one, once. This has
 * no other imports, so a page that only needs the order stays small. */
export function normalizeHomepageSectionOrder(value: unknown): SectionId[] {
  const requested: unknown[] = Array.isArray(value) ? value : [];
  return [...new Set([...requested, ...sections])].filter(
    (key): key is SectionId => sections.includes(key as SectionId),
  );
}
