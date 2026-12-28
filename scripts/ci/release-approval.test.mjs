import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { changedFiles, needsAni } from "./release-approval.mjs";

test("pages, components, looks, docs and tests ship by themselves", () => {
  assert.deepEqual(
    needsAni([
      "apps/www/src/pages/index.astro",
      "apps/www/public/images/a.webp",
      "apps/admin/src/components/data/RecordsView.tsx",
      "apps/admin/src/components/workspace/PageHeader.tsx",
      "packages/brand/src/tokens.css",
      "packages/site/src/components/Card.astro",
      "apps/admin/src/lib/admin-auth.test.ts",
      "docs/SECURITY.md",
      "CLAUDE.md",
    ]),
    [],
  );
});

test("the database, sign-in, security and anything unknown wait for Ani", () => {
  const held = [
    ".github/workflows/deploy.yml",
    "scripts/ci/release-approval.mjs",
    "package.json",
    "pnpm-lock.yaml",
    "patches/x.patch",
    "turbo.json",
    "apps/www/wrangler.toml",
    "apps/www/astro.config.mjs",
    "apps/www/src/middleware.ts",
    "apps/www/src/worker.ts",
    "apps/www/src/lib/security-headers.ts",
    "apps/www/public/_headers",
    "apps/www/src/pages/api/health.ts",
    "apps/admin/migrations/content-publication/0007_x.sql",
    "apps/admin/src/lib/access-identity.ts",
    "apps/admin/src/lib/admin-csp.ts",
    "apps/admin/src/lib/admin-logout.ts",
    "apps/admin/src/lib/crypto.ts",
    "apps/admin/src/lib/escape.ts",
    "apps/admin/src/lib/editorial-local-csrf-policy.ts",
    "apps/admin/src/lib/private-reader-wiki.ts",
    "apps/admin/src/editorial/d1-drafts.ts",
    "apps/admin/src/components/data/useDataSession.ts",
    "packages/content/src/public/schema.ts",
    "something/new.ts",
  ];
  assert.deepEqual(needsAni(held), held);
  assert.deepEqual(needsAni(["apps/www/src/pages/index.astro", held[0]]), [
    held[0],
  ]);
});

test("a change that a later merge undid still counts", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "release-approval-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd, encoding: "utf8" },
    ).trim();
  const commit = (file, body) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), body);
    git("add", file);
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const first = commit("turbo.json", "a");
  commit("turbo.json", "b");
  commit("turbo.json", "a");
  const last = commit("apps/www/src/pages/a b.astro", "x");
  assert.deepEqual(changedFiles(first, last, cwd).sort(), [
    "apps/www/src/pages/a b.astro",
    "turbo.json",
  ]);
});
