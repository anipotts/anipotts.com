import { parseEditorialSource } from "@anipotts/content/editorial/source";
import { expect, it } from "vitest";
import { homeSectionIsShown, homeSectionOrder } from "./home-sections";
import { swapHomeSections } from "./swap-home-sections";

const source = `---
sections:
  past_work:
    visible: false
section_order: [intro, past_work, latest_thoughts]
---
`;
it("trades Work and Writing and leaves the introduction where it is", () => {
  const swapped = swapHomeSections(source);
  expect(homeSectionOrder(parseEditorialSource(swapped).data)).toEqual([
    "intro",
    "latest_thoughts",
    "past_work",
  ]);
  expect(
    homeSectionOrder(parseEditorialSource(swapHomeSections(swapped)).data),
  ).toEqual(["intro", "past_work", "latest_thoughts"]);
});
it("shows a section unless the page says otherwise", () => {
  const { data } = parseEditorialSource(source);
  expect(homeSectionIsShown(data, "past_work")).toBe(false);
  expect(homeSectionIsShown(data, "latest_thoughts")).toBe(true);
});
