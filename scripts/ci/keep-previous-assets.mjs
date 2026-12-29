#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { finishedPushReleases, lastShippedRun } from "./release-baseline.mjs";

const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** A content hash in the name means the same name is always the same file. */
const HASHED = /^[\w.@-]+\.[\w-]{8}\.(?!map$)[a-z0-9]+$/iu;

/** Copy the hashed files `previous` has and `current` lacks. A file's modified
 * time is the last release that built it, and the release tar keeps it, so
 * files no release has built for seven days drop out. */
export async function keepPreviousAssets(previous, current, now = Date.now()) {
  const present = new Set(await readdir(current));
  const built = new Date(now);
  for (const name of present) await utimes(join(current, name), built, built);
  const kept = [];
  for (const name of await readdir(previous)) {
    const source = join(previous, name);
    const stat = await lstat(source);
    if (
      present.has(name) ||
      !HASHED.test(name) ||
      !stat.isFile() ||
      now - stat.mtimeMs > KEEP_MS
    )
      continue;
    await copyFile(source, join(current, name));
    await utimes(join(current, name), stat.mtime, stat.mtime);
    kept.push(name);
  }
  return kept.sort();
}

/** The newest build the run uploaded. Rerunning the whole run uploads another. */
export function releaseBuild(artifacts) {
  return (artifacts ?? [])
    .filter(({ name, expired }) => /^release-\d+$/u.test(name) && !expired)
    .sort((a, b) => b.id - a.id)[0];
}

async function api(env, path) {
  const response = await fetch(
    `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/${path}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GH_TOKEN}`,
      },
      signal: AbortSignal.timeout(120_000),
    },
  );
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return response;
}

async function download(env) {
  const { id } = lastShippedRun(await finishedPushReleases(env));
  const list = await (await api(env, `runs/${id}/artifacts`)).json();
  const build = releaseBuild(list.artifacts);
  if (!build) throw new Error(`release run ${id} has no build left to copy`);
  const response = await api(env, `artifacts/${build.id}/zip`);
  return { build, bytes: Buffer.from(await response.arrayBuffer()) };
}

async function main(env) {
  let release;
  try {
    release = await download(env);
  } catch (error) {
    // Old files are a courtesy to open pages. Their absence must not hold a fix.
    console.log(
      `::warning::Pages from the last release may lose their styles for a moment: ${error.message}`,
    );
    return;
  }
  const { build, bytes } = release;
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (digest !== build.digest)
    throw new Error("the last release's build does not match its digest");
  const directory = await mkdtemp(join(tmpdir(), "previous-release-"));
  try {
    const zip = join(directory, "release.zip");
    await writeFile(zip, bytes);
    execFileSync("unzip", ["-q", zip, "-d", directory]);
    for (const app of ["www", "admin"]) {
      const assets = `apps/${app}/dist/client/_astro`;
      const target = join(directory, app);
      await mkdir(target);
      execFileSync("tar", [
        "-xzf",
        join(directory, `${app}.tar.gz`),
        "-C",
        target,
        assets,
      ]);
      const kept = await keepPreviousAssets(join(target, assets), assets);
      console.log(`${app}: kept ${kept.length} files`, kept.join(" "));
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main(process.env);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
