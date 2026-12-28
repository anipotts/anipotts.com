#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { verifyEditorialBoundary } from "./editorial-release-smoke.mjs";
import { smokeRelease } from "./release-smoke.mjs";
import { activeVersion, previousRelease } from "./worker-version.mjs";

/** Deploy order. A failed release restores in the reverse order. */
export const PRODUCTION_WORKERS = [
  {
    target: "www",
    config: "apps/www/wrangler.toml",
    baseUrl: "https://anipotts.com",
  },
  {
    target: "admin",
    config: "apps/admin/wrangler.toml",
    baseUrl: "https://admin.anipotts.com",
  },
];
/** Provider metadata can lag an upload by a few seconds. */
const settleDelays = [5_000, 10_000];

function wrangler(args) {
  try {
    return execFileSync("pnpm", ["exec", "wrangler", ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 2 * 1024 * 1024,
    });
  } catch {
    // Provider output may contain account information, so it stays here.
    throw new Error(`wrangler ${args[0]} failed`);
  }
}

const provider = {
  active: (config) =>
    activeVersion(
      JSON.parse(
        wrangler(["deployments", "status", "--config", config, "--json"]),
      ),
    ),
  rollback: (config, version) =>
    wrangler([
      "rollback",
      version,
      "--config",
      config,
      "--message",
      `automatic rollback of release ${process.env.GITHUB_SHA || "unknown"}`,
      "--yes",
    ]),
  release: previousRelease,
  smoke: smokeRelease,
  boundary: verifyEditorialBoundary,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Record every Worker before the first production effect. Admin health sits
 * behind Access and no release identity can read it, so a restored admin is
 * checked at the owner boundary instead. */
export async function captureProduction(io = provider) {
  const captured = [];
  for (const worker of PRODUCTION_WORKERS) {
    captured.push({
      target: worker.target,
      version: await io.active(worker.config),
      ...(worker.target === "www"
        ? { release: await io.release(worker.baseUrl) }
        : {}),
    });
  }
  return captured;
}

async function verifyRestored(worker, saved, io) {
  if (worker.target === "admin") return io.boundary();
  const { sha, schema } = saved.release;
  return io.smoke({
    baseUrl: worker.baseUrl,
    ...(sha === "unknown"
      ? { allowUnversioned: true }
      : { expectedSha: sha, expectedSchema: schema }),
  });
}

/** An upload that failed or was cancelled may still have gone live. */
async function wentLive(worker, saved, io) {
  for (let attempt = 0; ; attempt += 1) {
    if ((await io.active(worker.config)) !== saved.version) return true;
    if (attempt >= settleDelays.length) return false;
    await io.sleep(settleDelays[attempt]);
  }
}

/** Restore every Worker this release changed. One failed restore never stops
 * the others. `outcomes` holds each deploy step's GitHub outcome. */
export async function restoreProduction(captured, outcomes, io = provider) {
  const results = [];
  for (const worker of [...PRODUCTION_WORKERS].reverse()) {
    const saved = captured.find((entry) => entry.target === worker.target);
    const outcome = outcomes[worker.target];
    if (!saved || !outcome || outcome === "skipped") continue;
    const result = { target: worker.target, version: saved.version };
    try {
      if (outcome !== "success" && !(await wentLive(worker, saved, io))) {
        results.push({ ...result, state: "unchanged" });
        continue;
      }
    } catch {
      // Status is unreadable: restoring the saved version is still correct.
    }
    try {
      await io.rollback(worker.config, saved.version);
      await verifyRestored(worker, saved, io);
      results.push({ ...result, state: "restored" });
    } catch (error) {
      results.push({ ...result, state: "failed", reason: error.message });
    }
  }
  return results;
}

async function main([command, file], env) {
  if (command === "capture" && file) {
    const captured = await captureProduction();
    writeFileSync(file, JSON.stringify(captured));
    console.log(JSON.stringify(captured));
  } else if (command === "restore" && file) {
    const results = await restoreProduction(
      JSON.parse(readFileSync(file, "utf8")),
      { www: env.WWW, admin: env.ADMIN },
    );
    const lines = results.map(
      ({ target, version, state, reason }) =>
        `- ${target}: ${state} (\`${version}\`)${reason ? `: ${reason}` : ""}`,
    );
    const report = [
      "## automatic rollback",
      "",
      ...(lines.length > 0 ? lines : ["- nothing was deployed"]),
      "",
    ].join("\n");
    console.log(report);
    if (env.GITHUB_STEP_SUMMARY)
      appendFileSync(env.GITHUB_STEP_SUMMARY, report);
    if (results.some(({ state }) => state === "failed"))
      throw new Error("a Worker was not restored; restore it by hand");
  } else {
    throw new Error(
      "usage: production-rollback.mjs <capture|restore> <live-versions-file>",
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
