#!/usr/bin/env node
/** Only Admin may bind the private draft stores. Every other Worker config, and
 * everything the public site is built from, must not name them at all. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const PRIVATE_STORES = [
  "DRAFTS_DB",
  "DRAFTS_MEDIA",
  "anipotts-drafts",
  "anipotts-drafts-media",
  "c494229d-cea0-4bec-b4b4-bd7a147e854f",
];
const ADMIN = "apps/admin/";
const PUBLIC_SOURCE = /^(?:apps\/www|packages)\//;
const WORKER_CONFIG = /(?:^|\/)wrangler[^/]*\.(?:toml|jsonc?)$/;

/** @param {{ path: string, text: string }[]} files */
export function privateStoreProblems(files) {
  const problems = [];
  for (const { path, text } of files) {
    if (path.startsWith(ADMIN)) continue;
    if (!PUBLIC_SOURCE.test(path) && !WORKER_CONFIG.test(path)) continue;
    const named = PRIVATE_STORES.filter((name) =>
      text.toLowerCase().includes(name.toLowerCase()),
    );
    if (named.length)
      problems.push(`${path} names a private store: ${named.join(", ")}`);
  }
  const admin = files.find(({ path }) => path === `${ADMIN}wrangler.toml`);
  for (const name of PRIVATE_STORES)
    if (!admin?.text.includes(`"${name}"`))
      problems.push(`${ADMIN}wrangler.toml no longer binds ${name}`);
  return problems;
}

export function trackedFiles() {
  return execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  )
    .split("\0")
    .filter(
      (path) =>
        path === `${ADMIN}wrangler.toml` ||
        WORKER_CONFIG.test(path) ||
        (PUBLIC_SOURCE.test(path) &&
          /\.(?:[cm]?[jt]sx?|astro|jsonc?|toml|sql)$/.test(path)),
    )
    .flatMap((path) => {
      try {
        return [{ path, text: readFileSync(path, "utf8") }];
      } catch (error) {
        // A deletion that is not committed yet.
        if (error.code === "ENOENT") return [];
        throw error;
      }
    });
}
