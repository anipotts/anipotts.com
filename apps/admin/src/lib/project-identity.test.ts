import { describe, expect, it } from "vitest";
import { safeLocalAssetUrl } from "@anipotts/content/public/urls";
import { projectSchema } from "@anipotts/content/public/schema";
import { projectRecordIdentity } from "./project-identity";

const identity = projectSchema.shape.identity;
const texts = [
  undefined,
  null,
  1,
  "",
  "/logo.svg",
  "/a%2fb.png",
  "/%2fevil.example",
  "//evil.example/x",
  "https://example.com/x.png",
  "/a b",
  "/a\\b",
  "globe",
  "Globe",
  "git-branch",
];

/** What the schema-based reader returned before lists stopped loading zod. */
function throughSchema(value: unknown) {
  const parsed = identity.safeParse(value ?? {});
  if (!parsed.success) return {};
  const { logo_src, logo_tone, icon } = parsed.data;
  return {
    ...(logo_src ? { logo_src } : {}),
    logo_tone,
    ...(icon ? { icon } : {}),
  };
}

describe("projectRecordIdentity", () => {
  it("matches the project schema", () => {
    const values: unknown[] = [undefined, null, 1, "x", [], {}, { other: 1 }];
    for (const logo_src of texts)
      for (const icon of texts)
        for (const logo_alt of [undefined, null, "", "Logo"])
          for (const logo_tone of [undefined, null, "light", "loud"])
            values.push({ logo_src, icon, logo_alt, logo_tone });
    for (const value of values)
      expect(
        projectRecordIdentity({ identity: value }),
        JSON.stringify(value),
      ).toEqual(throughSchema(value));
  });

  it("allows the same logo addresses as the project schema", () => {
    const parts = [
      "/",
      "\\",
      "%2f",
      "%5C",
      "%0a",
      "a",
      ".",
      " ",
      "<",
      ":",
      "?",
    ];
    const check = (text: string, depth: number) => {
      expect(safeLocalAssetUrl(text), JSON.stringify(text)).toBe(
        identity.shape.logo_src.safeParse(text).success,
      );
      if (depth) for (const part of parts) check(text + part, depth - 1);
    };
    check("", 3);
  });
});
