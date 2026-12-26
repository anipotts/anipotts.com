import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

// Both icon barrels load every icon they ship (4,500 and 740 files), and each
// isolated test file pays for that again. Import the named icons from their own
// files instead. The names come from the barrels, so aliases resolve too, and
// any import this cannot map is left on the barrel.
const require = createRequire(
  new URL("../../apps/admin/package.json", import.meta.url),
);

/** Exported name to the file and name behind it, for either barrel's syntax. */
function readBarrel(path) {
  const code = readFileSync(path, "utf8");
  const split = (list) =>
    list
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [name, alias = name] = entry.split(/\s+as\s+/);
        return { name, alias };
      });
  const locals = new Map();
  for (const [, list, file] of code.matchAll(
    /import \{([^}]*)\} from "([^"]+)"/g,
  ))
    for (const { name, alias } of split(list))
      locals.set(alias, { name, file });
  const exported = new Map();
  for (const [, list, file] of code.matchAll(
    /export \{([^}]*)\}(?: from "([^"]+)")?/g,
  ))
    for (const { name, alias } of split(list)) {
      const target = file ? { name, file } : locals.get(name);
      if (target)
        exported.set(alias, {
          name: target.name,
          file: resolve(dirname(path), target.file),
        });
    }
  return exported;
}

const phosphor = require
  .resolve("@phosphor-icons/react")
  .replace("index.cjs.js", "index.es.js");
const sdkIcons = require
  .resolve("@openai/apps-sdk-ui/css")
  .replace("styles/index.css", "components/Icon/index.js");
const barrels = [
  { from: "@phosphor-icons/react", path: phosphor },
  { from: "../Icon", path: sdkIcons, within: "/@openai/apps-sdk-ui/" },
];

export function directIcons() {
  const maps = new Map();
  return {
    name: "direct-icon-imports",
    enforce: "pre",
    transform(code, id) {
      let result = code;
      for (const { from, path, within } of barrels) {
        if (within ? !id.includes(within) : id.includes("/node_modules/"))
          continue;
        if (!code.includes(`"${from}"`)) continue;
        if (!maps.has(path)) maps.set(path, readBarrel(path));
        const names = maps.get(path);
        result = result.replace(
          /import\s*\{([^}]*)\}\s*from\s*"([^"]+)";/g,
          (whole, list, source) => {
            if (source !== from) return whole;
            const lines = list
              .split(",")
              .map((entry) => entry.trim())
              .filter((entry) => entry && !entry.startsWith("type "))
              .map((entry) => {
                const [name, alias = name] = entry.split(/\s+as\s+/);
                const icon = names.get(name);
                return (
                  icon &&
                  `import { ${icon.name} as ${alias} } from ${JSON.stringify(icon.file)};`
                );
              });
            // Keep the line count, so failures point at the right source line.
            return lines.every(Boolean)
              ? lines.join("") + "\n".repeat(whole.split("\n").length - 1)
              : whole;
          },
        );
      }
      return result === code ? undefined : { code: result, map: null };
    },
  };
}
