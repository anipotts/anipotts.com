import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";

// What each page downloads before it can respond, from the production build.
// One import in a shared helper once put zod, YAML, Markdown and a syntax
// highlighter on every page. When a limit fails, look for a new import first;
// raise it only for something the page really uses.
const pages = [
  ["Status, Activity, Alerts", ["AdminShell", "ObservabilityWorkspace"], 380],
  ["Overview, Records, Wiki", ["AdminShell", "PrivateShell"], 470],
  ["Career", ["AdminShell", "CareerWorkspace"], 350],
  ["Content library", ["EditorialApp"], 380],
  ["Sign out", ["Logout"], 155],
];
const editorOnly = { zod: "ZodError", yaml: "YAMLParseError" };

const dir = fileURLToPath(
  new URL("../../dist/client/_astro/", import.meta.url),
);
const chunks = new Map(
  readdirSync(dir)
    .filter((name) => name.endsWith(".js"))
    .map((name) => {
      const code = readFileSync(dir + name, "utf8");
      const imports = [
        ...code.matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/g),
      ].map((match) => match[1]);
      return [name, { code, imports, gzip: gzipSync(code).length }];
    }),
);

function download(entries) {
  const seen = new Set();
  const queue = [];
  // The React renderer hydrates every island.
  for (const entry of [...entries, "client"]) {
    const found = [...chunks.keys()].filter((name) =>
      name.startsWith(`${entry}.`),
    );
    expect(found, `no built chunk for ${entry}`).not.toEqual([]);
    queue.push(...found);
  }
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    queue.push(...chunks.get(name).imports);
  }
  return [...seen].map((name) => ({ name, ...chunks.get(name) }));
}

it.each(pages)("%s stays within its download limit", (_, entries, limit) => {
  const files = download(entries);
  for (const [library, mark] of Object.entries(editorOnly))
    expect(
      files.filter(({ code }) => code.includes(mark)).map(({ name }) => name),
      `${library} belongs to the editor only`,
    ).toEqual([]);
  const kilobytes = files.reduce((sum, { gzip }) => sum + gzip, 0) / 1024;
  expect(Math.round(kilobytes)).toBeLessThanOrEqual(limit);
});

it("still finds both libraries in the editor", () => {
  const files = download(["HomeEditor"]);
  for (const mark of Object.values(editorOnly))
    expect(files.some(({ code }) => code.includes(mark))).toBe(true);
});
