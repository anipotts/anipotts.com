// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { publicIcons } from "../../../../config/astro/public-icons.mjs";
import { projectIconOptions } from "./project-media";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

describe("public icons", () => {
  it("cover every icon a public component or the editor can name", () => {
    const named = new Set<string>(
      projectIconOptions.map(({ value }) => value).filter(Boolean),
    );
    const files = globSync(
      [
        "apps/www/src/**/*.{astro,ts,tsx}",
        "packages/site/src/**/*.{astro,ts}",
        "packages/content/src/public/*.ts",
      ],
      { cwd: root },
    );
    for (const file of files)
      for (const [, name] of readFileSync(join(root, file), "utf8").matchAll(
        /["'`]ph:([a-z-]+)["'`]/g,
      ))
        named.add(name!);
    // CardAction draws this for a project with neither a logo nor an icon.
    named.add("globe");
    expect([...named].filter((name) => !publicIcons.includes(name))).toEqual(
      [],
    );
  });

  it("all exist in Phosphor", () => {
    const { resolve } = createRequire(import.meta.url);
    const { icons } = JSON.parse(
      readFileSync(
        join(dirname(resolve("@iconify-json/ph/package.json")), "icons.json"),
        "utf8",
      ),
    );
    expect(publicIcons.filter((name) => !(name in icons))).toEqual([]);
  });
});
