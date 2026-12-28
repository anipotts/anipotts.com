import { describe, expect, it } from "vitest";
import {
  homepageProjects,
  workBucketProjects,
  type ProjectPlace,
} from "./project-order.js";

const project = (
  slug: string,
  place: Partial<ProjectPlace> = {},
): ProjectPlace => ({
  slug,
  kind: "project",
  public_state: "featured",
  homepage_placement: "none",
  homepage_order: 0,
  sort_order: 0,
  ...place,
});
const slugs = (projects: ProjectPlace[]) => projects.map(({ slug }) => slug);

describe("homepage projects", () => {
  const all = [
    project("low", { homepage_placement: "work", homepage_order: 1 }),
    project("job", { homepage_placement: "experience", kind: "experience" }),
    project("high", { homepage_placement: "work", homepage_order: 9 }),
    project("off"),
  ];
  it("uses each project's own placement until the page names its projects", () => {
    expect(slugs(homepageProjects(all, "work", {}))).toEqual(["high", "low"]);
    expect(slugs(homepageProjects(all, "work", { limit: 1 }))).toEqual([
      "high",
    ]);
    expect(slugs(homepageProjects(all, "experience", {}))).toEqual(["job"]);
  });
  it("shows what the page names, in its order, without what is gone", () => {
    const section = { project_slugs: ["off", "gone", "low", "off"], limit: 1 };
    expect(slugs(homepageProjects(all, "work", section))).toEqual([
      "off",
      "low",
    ]);
    expect(homepageProjects(all, "work", { project_slugs: [] })).toEqual([]);
  });
});

it("orders a Work page group by the page, then what it has not placed", () => {
  const all = [
    project("b", { sort_order: 5 }),
    project("a", { sort_order: 9 }),
    project("new", { sort_order: 1 }),
    project("listed", { public_state: "listed" }),
    project("job", { kind: "experience" }),
  ];
  expect(slugs(workBucketProjects(all, "selected"))).toEqual(["a", "b", "new"]);
  expect(slugs(workBucketProjects(all, "selected", ["b", "listed"]))).toEqual([
    "b",
    "a",
    "new",
  ]);
  expect(slugs(workBucketProjects(all, "archive"))).toEqual(["listed"]);
  expect(slugs(workBucketProjects(all, "experience"))).toEqual(["job"]);
});
