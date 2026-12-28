import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { heldFiles, mergesSince, needsAni } from "./release-approval.mjs";

const harmless = () => "<p>hello</p>";

test("pages, components, looks, docs and tests ship by themselves", () => {
  assert.deepEqual(
    needsAni(
      [
        "apps/www/src/pages/index.astro",
        "apps/www/public/images/a.webp",
        "apps/admin/src/components/data/RecordsView.tsx",
        "apps/admin/src/components/workspace/PageHeader.tsx",
        "packages/brand/src/tokens.css",
        "packages/site/src/components/Card.astro",
        "apps/admin/src/lib/chart.ts",
        "apps/admin/src/lib/admin-auth.test.ts",
        "docs/SECURITY.md",
        "CLAUDE.md",
      ],
      harmless,
    ),
    [],
  );
});

test("the database, sign-in, security and anything unknown wait for Ani", () => {
  const held = [
    ".github/workflows/deploy.yml",
    "scripts/ci/release-approval.mjs",
    "package.json",
    "pnpm-lock.yaml",
    "turbo.json",
    "apps/www/wrangler.toml",
    "apps/www/src/middleware.ts",
    "apps/www/src/worker.ts",
    "apps/www/src/lib/security-headers.ts",
    "apps/www/public/_headers",
    "apps/www/src/pages/api/health.ts",
    "apps/admin/migrations/content-publication/0007_x.sql",
    "apps/admin/src/lib/access-identity.ts",
    "apps/admin/src/lib/crypto.ts",
    "apps/admin/src/lib/admin-csp.ts",
    "apps/admin/src/lib/editorial-return-path.ts",
    "packages/site/src/lib/public-markdown.ts",
    "apps/admin/src/editorial/d1-drafts.ts",
    "apps/admin/src/data/personal-context.ts",
    "apps/admin/src/components/data/useDataSession.ts",
    "packages/content/src/public/schema.ts",
    "something/new.ts",
  ];
  assert.deepEqual(needsAni(held, harmless), held);
});

test("sensitive text holds a view's changed lines and all of a logic file", (t) => {
  const { cwd, commit } = repository(t);
  const view = "apps/admin/src/components/Editor.tsx";
  const logic = "apps/admin/src/lib/editorial-client.ts";
  const secret = "const token = readEditorialCsrf();\n";
  const before = commit({ [view]: `${secret}a\n`, [logic]: `${secret}a\n` });
  const nearby = commit({ [view]: `${secret}b\n`, [logic]: `${secret}b\n` });
  const touched = commit({ [view]: "b\n" });
  const held = (from, to) => heldFiles(mergesSince(from, to, cwd), cwd);
  assert.deepEqual(held(before, nearby), [logic]);
  assert.deepEqual(held(nearby, touched), [view], "removing a check counts");
});

test("a sensitive change that a later merge undid still counts", (t) => {
  const { cwd, commit } = repository(t);
  const page = "apps/www/src/pages/a [b].astro";
  const held = (from, to) => heldFiles(mergesSince(from, to, cwd), cwd);
  const first = commit({ [page]: "one" });
  const second = commit({ [page]: "two" });
  assert.deepEqual(held(first, second), []);
  commit({ [page]: "document.cookie" });
  const last = commit({ [page]: "two" });
  assert.deepEqual(held(first, last), [page]);
  assert.deepEqual(mergesSince(last, last, cwd), []);
});

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), "release-approval-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd, encoding: "utf8" },
    ).trim();
  git("init", "-q");
  const commit = (files) => {
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), body);
      git("--literal-pathspecs", "add", file);
    }
    git("commit", "-qm", "change");
    return git("rev-parse", "HEAD");
  };
  return { cwd, commit };
}
