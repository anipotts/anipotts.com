#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SHA_PATTERN = /^[0-9a-f]{40}$/u;

function newestFinished(runs, events) {
  return (runs ?? [])
    .filter(
      (run) =>
        events.includes(run.event) &&
        run.head_branch === "main" &&
        run.status === "completed" &&
        run.conclusion === "success" &&
        SHA_PATTERN.test(run.head_sha ?? ""),
    )
    .sort((a, b) => b.run_number - a.run_number)[0];
}

/** The commit of the last push release that finished. A cancelled, rejected or
 * rolled back release does not count, so the next one covers its changes. A
 * manual run does not count either, so the next push release still lists and
 * judges its changes. */
export function lastShippedSha(runs) {
  const shipped = newestFinished(runs, ["push"]);
  if (!shipped) throw new Error("no finished push release was found");
  return shipped.head_sha;
}

/** The run whose Workers are live. A manual release ships both apps too. */
export function liveRun(runs) {
  const live = newestFinished(runs, ["push", "workflow_dispatch"]);
  if (!live) throw new Error("no finished release was found");
  return live;
}

/** Refuse a source that does not contain the last shipped release, such as a
 * rerun of an older run after a newer one shipped. */
export function releaseBaseline(runs, sourceSha, isAncestor) {
  const baseline = lastShippedSha(runs);
  if (!isAncestor(baseline, sourceSha))
    throw new Error(
      `release ${baseline} already shipped and ${sourceSha} does not contain it`,
    );
  return baseline;
}

export async function finishedReleases(env, filter = "") {
  const query = `branch=main&status=success&per_page=20${filter}`;
  const response = await fetch(
    `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?${query}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GH_TOKEN}`,
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok)
    throw new Error(`release history returned HTTP ${response.status}`);
  return (await response.json()).workflow_runs;
}

function gitIsAncestor(ancestor, descendant) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const baseline = releaseBaseline(
      await finishedReleases(process.env, "&event=push"),
      process.argv[2],
      gitIsAncestor,
    );
    console.log(`baseline_sha=${baseline}`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
