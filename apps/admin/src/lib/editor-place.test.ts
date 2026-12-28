// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { rememberedPlace, rememberPlace } from "./editor-place";

const article = { kind: "writing", id: "long" } as const;
const day = 24 * 60 * 60 * 1000;
beforeEach(() => localStorage.clear());

it("returns to where a piece was left, for a week", () => {
  rememberPlace(article, 812.4, 1000);
  expect(rememberedPlace(article, 1000 + day)).toBe(812);
  expect(rememberedPlace({ kind: "work", id: "long" }, 1000)).toBe(0);
  expect(rememberedPlace(article, 1000 + 8 * day)).toBe(0);
});
it("forgets a piece left at its top, and starts over from bad storage", () => {
  rememberPlace(article, 500, 1000);
  rememberPlace(article, 0, 2000);
  expect(rememberedPlace(article, 2000)).toBe(0);
  localStorage.setItem("editor-place:v1", "not json");
  expect(rememberedPlace(article)).toBe(0);
  rememberPlace(article, 40);
  expect(rememberedPlace(article)).toBe(40);
});
