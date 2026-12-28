// Packages that only work when they move together.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const admin = JSON.parse(readFileSync("apps/admin/package.json", "utf8"));
const lock = parse(readFileSync("pnpm-lock.yaml", "utf8"));
const react = lock.importers["apps/admin"].dependencies.react.version;
const dom =
  lock.importers["apps/admin"].dependencies["react-dom"].version.split("(")[0];
assert.equal(
  react,
  dom,
  "the frozen lock must pair identical React and DOM runtimes",
);
const runtime = readFileSync(".nvmrc", "utf8").trim().split(".")[0];
for (const file of ["apps/admin/package.json"]) {
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(
    manifest.devDependencies["@types/node"].replace(/^[~^]/, "").split(".")[0],
    runtime,
    `${file} declarations must match the Node major in .nvmrc`,
  );
}
assert.equal(admin.dependencies.react, admin.dependencies["react-dom"]);

const www = JSON.parse(readFileSync("apps/www/package.json", "utf8"));
for (const name of ["astro", "@astrojs/cloudflare"]) {
  assert.equal(
    admin.dependencies[name],
    www.dependencies[name],
    `${name} must stay paired across the apps`,
  );
  assert.match(
    admin.dependencies[name],
    /^\d+\.\d+\.\d+$/,
    `${name} patch selection must not float to an unreviewed minor during lock repair`,
  );
}
const rootManifest = JSON.parse(readFileSync("package.json", "utf8"));
assert.match(rootManifest.devDependencies.wrangler, /^\d+\.\d+\.\d+$/);

// Neutral publishes an exact Core peer. Treat this family as a single
// qualified migration instead of silently mixing its component/theme APIs.
assert.equal(admin.dependencies["@astryxdesign/core"], "0.7.1");
assert.equal(
  admin.dependencies["@astryxdesign/theme-neutral"],
  admin.dependencies["@astryxdesign/core"],
);
assert.equal(admin.devDependencies["@astryxdesign/cli"], "0.7.1");
assert.equal(
  rootManifest.pnpm.patchedDependencies["@astryxdesign/core@0.7.1"],
  "patches/@astryxdesign__core@0.7.1.patch",
);
