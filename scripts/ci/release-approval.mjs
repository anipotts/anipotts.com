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
const APPEARANCE = /^(?:apps|packages)\/.+\.(?:css|png|webp|jpg|ico|woff2)$/u;

/** Pages, components and what they read. Admin's `data` and `editorial` hold
 * private records and drafts, so they wait. */
const VIEWS = [
  /^apps\/www\/src\/(?:components|pages)\//u,
  /^packages\/(?:brand|site)\/src\/(?:components|layouts)\//u,
  /^apps\/admin\/src\/(?:components|layouts|pages|themes)\//u,
];
const LOGIC =
  /^apps\/(?:www|admin)\/src\/lib\/|^packages\/(?:brand|site)\/src\//u;

/** Files in those places that touch something sensitive, by name... */
const SENSITIVE_NAME =
  /\/api\/|-api\.|access|auth|bound|canary|cookie|credential|crypt|csp|csrf|delete|destination|\benv\b|escape|fetch|generated|\/headers?\.|-headers?\.|html|http|markdown|log-?(?:in|out)|middleware|owne[dr]|private|publi(?:cation|sh)|reader|redirect|relay|response|return-path|rich-text|routes?\.|runtime-contract|secret|secur|server|session|sign-?(?:in|out)|store|strict|token|worker|write/iu;

/** ...or by what they say. */
const SENSITIVE_TEXT =
  /csrf|credentials?\b|cf-access|cookie|innerHTML|set:html|srcdoc|postMessage|\beval\(|Content-Security-Policy|_DB\b|\.prepare\(|crypto\.|API_KEY|_SECRET|_TOKEN|fetch\(|(?:local|session)Storage/iu;

/** The files that make a release wait for Ani. Anything not recognized waits,
 * so workflows, scripts, dependencies, migrations and this rule always do.
 * A view waits when a line that changed is sensitive. Logic waits when any line
 * is, because a change beside a check can break it. */
export function needsAni(files, read) {
  return files.filter((file) => {
    if (NOT_SHIPPED.some((pattern) => pattern.test(file))) return false;
    if (APPEARANCE.test(file)) return false;
    if (SENSITIVE_NAME.test(file)) return true;
    if (VIEWS.some((pattern) => pattern.test(file)))
      return SENSITIVE_TEXT.test(read(file, "changed lines"));
    return !LOGIC.test(file) || SENSITIVE_TEXT.test(read(file, "whole file"));
  });
}

const git = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });

/** Every merge since the baseline with the files it touched, so a later merge
 * that undoes an earlier one does not hide it. */
export function mergesSince(baseline, source, cwd = process.cwd()) {
  return git(cwd, "rev-list", "--first-parent", `${baseline}..${source}`)
    .split("\n")
    .filter(Boolean)
    .map((sha) => ({
      sha,
      files: git(
        cwd,
        "diff",
        "--no-renames",
        "--name-only",
        "-z",
        `${sha}^1`,
        sha,
      )
        .split("\0")
        .filter(Boolean),
    }));
}

/** The files Ani has to look at, across every merge. */
export function heldFiles(merges, cwd = process.cwd()) {
  const held = merges.flatMap(({ sha, files }) =>
    needsAni(files, (file, part) =>
      git(
        cwd,
        "diff",
        "--no-renames",
        "--text",
        part === "whole file" ? "--unified=1000000" : "--unified=0",
        `${sha}^1`,
        sha,
        "--",
        `:(literal)${file}`,
      )
        .split("\n")
        // The header and hunk lines repeat names and nearby code.
        .slice(4)
        .filter((line) => !line.startsWith("@@"))
        .join("\n"),
    ),
  );
  return [...new Set(held)];
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const merges = mergesSince(process.argv[2], process.argv[3]);
  const held = heldFiles(merges);
  // An empty range means the baseline was wrong, not that the release is safe.
  console.log(`automatic=${merges.length > 0 && held.length === 0}`);
  for (const file of held.slice(0, 20)) console.error(file);
}
