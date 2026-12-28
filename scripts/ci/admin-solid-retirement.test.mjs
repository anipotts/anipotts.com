import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

assert.equal(existsSync("apps/admin-solid/package.json"), false);
assert.equal(existsSync("config/admin-solid-retirement.json"), false);
for (const path of [".github/workflows/deploy.yml", "turbo.json"]) {
  assert.doesNotMatch(readFileSync(path, "utf8"), /admin[-_]solid/);
}
console.log("legacy admin absent from active apps and deployment targets");
