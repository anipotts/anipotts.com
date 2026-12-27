import { expect, it } from "vitest";
import { handSearch, onHandedSearch, takeSearch } from "./search-handoff";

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
it("gives words straight to a page that is already open", () => {
  const got: string[] = [];
  const stop = onHandedSearch("records", (words) => got.push(words));
  handSearch("records", "garden");
  expect(got).toEqual(["garden"]);
  expect(takeSearch("records")).toBe("");
  stop();
  handSearch("records", "pottery");
  expect(got).toEqual(["garden"]);
  expect(takeSearch("records")).toBe("pottery");
});
