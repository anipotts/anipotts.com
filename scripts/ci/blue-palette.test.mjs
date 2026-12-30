#!/usr/bin/env node
// docs/design/blues.md lists every blue the public site draws with. A blue that is
// added, changed or removed in code has to change there too.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const SOURCES = ["packages/brand/src", "packages/site/src", "apps/www/src"];
// Other companies' logos, and colors to compare that production never ships.
const SKIP = [
  /\/marks[^/]*\.ts$/,
  /\/project-marks\.ts$/,
  /\/current-tuner\.ts$/,
];
const HEX = /#[0-9a-f]{6}\b/gi;
const BYTES = /\[0x([0-9a-f]{2}), 0x([0-9a-f]{2}), 0x([0-9a-f]{2})\]/gi;

const colors = (text) => [
  ...(text.match(HEX) ?? []).map((hex) => hex.toLowerCase()),
  ...[...text.matchAll(BYTES)].map((m) =>
    `#${m[1]}${m[2]}${m[3]}`.toLowerCase(),
  ),
];
// Pale and near-black blues count; plain grays do not.
const isBlue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return b > g && g >= r && b - r >= 8;
};

const code = new Map();
for (const file of execFileSync("git", ["ls-files", ...SOURCES], {
  encoding: "utf8",
}).split("\n")) {
  if (!/\.(astro|css|ts|mjs)$/.test(file) || SKIP.some((s) => s.test(file)))
    continue;
  for (const hex of colors(readFileSync(file, "utf8")))
    if (!code.has(hex)) code.set(hex, file);
}
const doc = readFileSync("docs/design/blues.md", "utf8");
const listed = new Set(colors(doc.split("## not in this list")[0]));

test("every blue in the code is in docs/design/blues.md", () => {
  const missing = [...code].filter(([hex]) => isBlue(hex) && !listed.has(hex));
  assert.deepEqual(missing, []);
});

test("every color in docs/design/blues.md is in the code", () => {
  assert.deepEqual(
    [...listed].filter((hex) => !code.has(hex)),
    [],
  );
});

test("the tide and ribbon rows match their tokens", () => {
  for (const [file, name] of [
    ["packages/brand/src/tokens.css", "tide"],
    ["packages/site/src/components/AmbientFlow.astro", "flow"],
  ]) {
    const css = readFileSync(file, "utf8");
    for (let i = 1; i <= 5; i++) {
      const token = `--${name}-${i}`;
      const row = doc
        .split("\n")
        .find((line) => line.startsWith(`| \`${token}\``));
      const set = [...css.matchAll(new RegExp(`${token}: ([^;]+);`, "g"))].map(
        ([, value]) =>
          value.startsWith("var(")
            ? css.match(new RegExp(`${value.slice(4, -1)}: (#[0-9a-f]{6})`))[1]
            : value,
      );
      assert.equal(set.length, 2, `${token} is set once per theme`);
      assert.deepEqual(colors(row ?? ""), set, token);
    }
  }
});
