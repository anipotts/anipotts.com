import { expect, it } from "vitest";
import { currentAddresses, recordAtAddress } from "./addresses.js";

const records = [
  { slug: "second", former_slugs: ["first", "third"] },
  { slug: "third" },
];

it("finds a record by an address it used to have", () => {
  expect(recordAtAddress(records, "first")).toBe(records[0]);
  expect(recordAtAddress(records, "third")).toBe(records[1]);
  expect(recordAtAddress(records, "nowhere")).toBeUndefined();
});

it("reads an old list of addresses as today's", () => {
  expect(currentAddresses(records, ["first", "gone", "second"])).toEqual([
    "second",
    "gone",
  ]);
});
