import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// The first mention of a layer places it for good, and the build decides which
// stylesheet comes first. Once a layout loaded Astryx before the order in
// styles/layers.css, so the SDK's reset took the padding and border from every
// Astryx field and chip in Content. It looked right under astro dev.
it("keeps the SDK's reset under Astryx in the built document styles", () => {
  const dir = fileURLToPath(
    new URL("../../dist/client/_astro/", import.meta.url),
  );
  const files = readdirSync(dir).filter((name) =>
    /^AdminDocument\..*\.css$/.test(name),
  );
  expect(files).toHaveLength(1);
  const css = readFileSync(dir + files[0], "utf8");
  const order = [
    ...new Set(
      [...css.matchAll(/@layer ([^{;]+)[{;]/g)].flatMap(([, names]) =>
        names.split(",").map((name) => name.trim()),
      ),
    ),
  ];
  const expected = readFileSync(
    new URL("../../src/styles/layers.css", import.meta.url),
    "utf8",
  )
    .match(/@layer ([^;]+);/)[1]
    .split(",")
    .map((name) => name.trim());
  expect(order.filter((name) => expected.includes(name))).toEqual(expected);
});
