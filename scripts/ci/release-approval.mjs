#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Never reaches production. */
const NOT_SHIPPED = [
  /^docs\//u,
  /^[^/]+\.md$|\/README\.md$/u,
  /\.test\.[a-z]+$/u,
  /^(?:apps|packages)\/[^/]+\/test\//u,
];

/** Looks only: no code to run. */
const APPEARANCE =
  /^(?:apps|packages)\/.+\.(?:css|svg|png|webp|jpg|ico|woff2)$/u;

/** Pages, components and what they read. */
const SITE_CODE = /^(?:apps|packages)\/[^/]+\/src\//u;

/** Names that touch the database, sign-in, security or private records. When a
 * new kind of sensitive file appears, name it here. */
const SENSITIVE =
  /\/api\/|\/src\/(?:data|editorial)\/|access|auth|bounded|canary|cookie|credential|crypt|csp|csrf|delete|\benv\b|escape|fetch|\/headers?\.|-headers?\.|html|http|json|log-?(?:in|out)|middleware|migrat|origin|owner|private|publi(?:cation|sh)|reader|redirect|relay|runtime-contract|schema|secret|secur|server|session|sign-?(?:in|out)|store|token|worker|write/iu;

/** The files that make a release wait for Ani. Anything not recognized waits,
 * so workflows, scripts, dependencies, migrations and this rule always do. */
export function needsAni(files) {
  return files.filter((file) => {
    if (NOT_SHIPPED.some((pattern) => pattern.test(file))) return false;
    if (APPEARANCE.test(file)) return false;
    return !SITE_CODE.test(file) || SENSITIVE.test(file);
  });
}

/** Every file each merge touched, so a later merge that undoes an earlier one
 * does not hide it. */
export function changedFiles(baseline, source, cwd = process.cwd()) {
  const output = execFileSync(
    "git",
    [
      "log",
      "-m",
      "--first-parent",
      "--no-renames",
      "--name-only",
      "--format=",
      "-z",
      `${baseline}..${source}`,
    ],
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return [...new Set(output.split("\0").map((file) => file.trim()))].filter(
    Boolean,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = changedFiles(process.argv[2], process.argv[3]);
  const held = needsAni(files);
  // An empty list means the range was wrong, not that the release is safe.
  console.log(`automatic=${files.length > 0 && held.length === 0}`);
  for (const file of held.slice(0, 20)) console.error(file);
}
