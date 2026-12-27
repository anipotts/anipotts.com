import { expect, it } from "vitest";
import { handSearch, takeSearch } from "./search-handoff";

it("hands words to the page they were meant for, once", () => {
  handSearch("wiki", "  garden ");
  expect(takeSearch("wiki")).toBe("garden");
  expect(takeSearch("wiki")).toBe("");
});
it("never gives one page the words left for another", () => {
  handSearch("records", "garden");
  expect(takeSearch("wiki")).toBe("");
  expect(takeSearch("records")).toBe("");
});
