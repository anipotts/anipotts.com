import { expect, it } from "vitest";
import { editorialFields } from "./editorial-fields";

it("describes home rich fields with independent markdown markers", () => {
  const rich = editorialFields({ kind: "page", id: "home" }).filter(
    (field) => field.rich,
  );
  expect(
    rich.map((field) => [field.path.join("."), field.formatPath?.join(".")]),
  ).toEqual([
    ["sections.intro.subheading", "sections.intro.subheading_format"],
    [
      "sections.intro.subheading_compact",
      "sections.intro.subheading_compact_format",
    ],
  ]);
});
it("asks a project for a title, one summary and a description", () => {
  expect(
    editorialFields({ kind: "work", id: "synthetic" }).map((field) =>
      field.path.join("."),
    ),
  ).toEqual(["title", "card_copy", "description"]);
  expect(
    editorialFields({ kind: "page", id: "writing" }).map((field) =>
      field.path.join("."),
    ),
  ).toEqual(expect.arrayContaining(["hero_summary", "hero_summary_compact"]));
});

it("exposes shared settings with displayed defaults and code-owned destinations", () => {
  const fields = editorialFields({ kind: "page", id: "home" });
  expect(
    fields.find(
      (field) => field.path.join(".") === "site_settings.navigation.work",
    )?.defaultValue,
  ).toBe("work");
  expect(
    fields.find(
      (field) => field.path.join(".") === "site_settings.footer.prompt",
    )?.defaultValue,
  ).toBe("have a question?");
  expect(
    fields.find(
      (field) => field.path.join(".") === "site_settings.seo.homepage_title",
    )?.defaultValue,
  ).toContain("Ani Potts");
  expect(
    fields.some((field) => field.path.join(".").includes("admin_href")),
  ).toBe(false);
  expect(
    fields.some((field) => field.path.join(".").includes("canonical_url")),
  ).toBe(false);
});
