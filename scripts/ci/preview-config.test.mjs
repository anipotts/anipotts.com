import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { parse } from "yaml";
import { previewConfigProblems } from "./preview-config.mjs";

const { experimental_readRawConfig: readRawConfig } = createRequire(
  new URL("../../apps/www/package.json", import.meta.url),
)("wrangler");
const { rawConfig } = readRawConfig({ config: "apps/www/wrangler.toml" });
const workflow = readFileSync(".github/workflows/preview.yml", "utf8");
const { jobs, permissions } = parse(workflow);

test("the committed preview config binds only the preview database", () => {
  assert.deepEqual(previewConfigProblems(rawConfig), []);
});

test("a preview that could reach production data is refused", () => {
  const production = rawConfig.d1_databases[0];
  for (const change of [
    { d1_databases: [production] },
    { d1_databases: [...rawConfig.previews.d1_databases, production] },
    { d1_databases: [] },
    { r2_buckets: rawConfig.r2_buckets },
    { services: [{ binding: "ADMIN", service: "anipotts-admin" }] },
    { vars: { CONTENT_RUNTIME: "cms", EXTRA: "1" } },
  ])
    assert.notDeepEqual(
      previewConfigProblems({ previews: { ...rawConfig.previews, ...change } }),
      [],
      JSON.stringify(change),
    );
  assert.notDeepEqual(previewConfigProblems({}), []);
});

test("previews never touch the production Worker or its secrets", () => {
  assert.deepEqual(permissions, { contents: "read" });
  const commands = Object.values(jobs)
    .flatMap((job) => job.steps)
    .map((step) => step.run ?? "")
    .join("\n")
    .split("\n")
    .filter((line) => line.includes("wrangler "));
  assert.equal(commands.length, 2);
  for (const command of commands) {
    assert.match(command, /wrangler preview /);
    assert.match(command, /--worker-name anipotts-www-preview /);
  }
  assert.doesNotMatch(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  for (const job of Object.values(jobs)) {
    assert.equal(job.environment, undefined);
    assert.match(job.if, /head\.repo\.full_name == github\.repository/);
  }
});

test("the config is checked before the deploy, and only the deploy step has the token", () => {
  const steps = jobs.preview.steps;
  const check = steps.findIndex((s) => s.run?.includes("preview-config.mjs"));
  const deploy = steps.findIndex((s) => s.run?.includes("wrangler preview"));
  assert.ok(check >= 0 && check < deploy);
  assert.deepEqual(
    steps.filter((s) => s.env?.CLOUDFLARE_API_TOKEN).map((s) => s.name),
    ["Deploy preview"],
  );
});
