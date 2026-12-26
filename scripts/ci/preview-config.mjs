#!/usr/bin/env node
/** Refuses a pull request preview whose Worker config could reach production
 * data. The preview workflow runs this on the built config just before it
 * deploys, and the workflow inventory test runs it on every pull request. */
import { readFileSync } from "node:fs";

const PREVIEW_DATABASE = {
  binding: "CONTENT_DB",
  database_name: "anipotts-content-preview",
  database_id: "9dfd6999-80a7-4f36-ac71-b10671ef7b29",
};
const ALLOWED_KEYS = new Set(["vars", "d1_databases", "observability"]);

/** @param {{ previews?: Record<string, unknown> }} config */
export function previewConfigProblems(config) {
  const previews = config.previews;
  if (!previews) return ["the Worker config has no previews block"];
  const problems = Object.keys(previews)
    .filter((key) => !ALLOWED_KEYS.has(key))
    .map((key) => `previews.${key} is not allowed`);
  if (JSON.stringify(previews.vars) !== '{"CONTENT_RUNTIME":"cms"}')
    problems.push('previews.vars must be exactly CONTENT_RUNTIME = "cms"');
  const databases = Array.isArray(previews.d1_databases)
    ? previews.d1_databases
    : [];
  const [database] = databases;
  if (
    databases.length !== 1 ||
    Object.keys(database).length !== Object.keys(PREVIEW_DATABASE).length ||
    Object.entries(PREVIEW_DATABASE).some(
      ([key, value]) => database[key] !== value,
    )
  )
    problems.push("previews must bind only the preview content database");
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: preview-config.mjs <built wrangler.json>");
    process.exit(2);
  }
  const problems = previewConfigProblems(
    JSON.parse(readFileSync(file, "utf8")),
  );
  for (const problem of problems) console.error(problem);
  process.exit(problems.length ? 1 : 0);
}
