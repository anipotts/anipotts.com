import { expect, it } from "vitest";
import { projectEditorialInventory } from "./editorial-inventory-projection";
import { siteLinks } from "./site-links";

it("lists what is on the website, at its public address", () => {
  const records = projectEditorialInventory(
    [
      { collection: "home", id: "home", data: { title: "Home" } },
      {
        collection: "projects",
        id: "one",
        data: { title: "One", slug: "first", public_state: "listed" },
      },
      {
        collection: "projects",
        id: "two",
        data: { title: "Two", public_state: "hidden" },
      },
      {
        collection: "writing",
        id: "three",
        data: { title: "Three", status: "published" },
      },
      {
        collection: "writing",
        id: "four",
        data: { title: "Four", status: "draft" },
      },
    ],
    [],
  );
  expect(siteLinks(records)).toEqual([
    { href: "/", title: "Home" },
    { href: "/work/first", title: "One" },
    { href: "/writing/three", title: "Three" },
  ]);
});
