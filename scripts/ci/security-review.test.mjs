#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { classifyRelease } from "./release-policy.mjs";
import {
  isSensitivePath,
  requiresSecurityReview,
  reviewFiles,
} from "./security-review.mjs";

function expectSensitive(file, expected) {
  assert.equal(isSensitivePath(file), expected, file);
}

expectSensitive(".github/workflows/deploy.yml", true);
expectSensitive("apps/admin/src/middleware.ts", true);
for (const file of [
  "apps/admin/src/lib/access-identity.ts",
  "apps/admin/src/lib/editorial-security.ts",
  "apps/admin/src/lib/editorial-owner.ts",
  "apps/admin/src/lib/editorial-handoff-client.ts",
  "apps/admin/src/lib/editorial-logout.ts",
  "apps/admin/src/data/life-owner-reader.ts",
  // The private Life reader the /life routes actually use. An earlier
  // "apps/admin/src/data/life-" prefix matched no real file, so this
  // transport was unscanned; keep a real path in this list.
  "apps/admin/src/data/personal-context.ts",
  "apps/admin/src/editorial/draft-store.ts",
  "apps/admin/wrangler.toml",
  "apps/www/wrangler.toml",
  "patches/@astryxdesign__core@0.4.6.patch",
  "patches/@astryxdesign__core@0.7.1.patch",
]) {
  expectSensitive(file, true);
  assert.ok(
    reviewFiles(
      [file],
      () => `const token = "${"ghp_" + "a".repeat(30)}";`,
    ).some((finding) => finding.rule === "github-token"),
    `literal credential must be detected in ${file}`,
  );
}
expectSensitive(
  "apps/admin/src/pages/api/admin/content/draft-operation.ts",
  true,
);
expectSensitive("apps/admin/src/pages/api/admin/passkey/status.ts", true);
expectSensitive("apps/admin/src/pages/auth/passkey.astro", true);
expectSensitive("workers/state/src/index.ts", true);
expectSensitive("packages/content/src/public/defaults.ts", true);
expectSensitive("packages/lib/src/cms/homepage.ts", true);
expectSensitive(
  "apps/admin/migrations/content-publication/0001_published_snapshots.sql",
  true,
);
expectSensitive("scripts/ci/security-review.mjs", true);
expectSensitive("package.json", true);
expectSensitive("docs/platform-architecture.md", false);
expectSensitive("apps/www/src/pages/index.astro", false);
expectSensitive("apps/admin/README.md", false);

// Protected surfaces, CI policy and local development inputs, and tooling
// roots are scanned too. Markdown inputs stay unscanned.
for (const file of [
  ".worktreeinclude",
  "config/release-train.json",
  "apps/admin/test/wrangler.jsonc",
  "packages/runtime-contract/src/index.ts",
  ".npmrc",
  "tsconfig.json",
  "e2e.www.config.ts",
  ".claude/settings.json",
  ".codex/config.toml",
  ".github/dependabot.yml",
  ".husky/pre-commit",
  "drizzle.config.ts",
]) {
  expectSensitive(file, true);
  assert.ok(
    reviewFiles(
      [file],
      () => `const token = "${"ghp_" + "a".repeat(30)}";`,
    ).some((finding) => finding.rule === "github-token"),
    `literal credential must be detected in ${file}`,
  );
}
for (const file of [
  "CLAUDE.md",
  "docs/worker-inventory.md",
  "docs/local-admin-preview-thread-prompt.md",
])
  expectSensitive(file, false);

// Every tracked file a change to which needs approval by name, or runs the
// CI policy or local development suites, is scanned unless it is Markdown.
// Route approval depends on the git status, which Security Review does not
// see, so a modified page stays unscanned (above).
const base = { sourceSha: "a".repeat(40), eventName: "pull_request" };
const unscanned = [];
for (const file of execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean)) {
  if (file.endsWith(".md")) continue;
  let release;
  try {
    release = classifyRelease([`M\t${file}`], base);
  } catch {
    // Historical migrations cannot be modified; they are scanned by prefix.
    if (!isSensitivePath(file)) unscanned.push(file);
    continue;
  }
  if (
    (release.risk === "approval" ||
      release.ci_policy_changed ||
      release.local_dev_changed) &&
    !isSensitivePath(file)
  )
    unscanned.push(file);
}
assert.deepEqual(unscanned, [], "approval and policy inputs must be scanned");

assert.equal(
  requiresSecurityReview([
    "docs/platform-architecture.md",
    "apps/admin/src/middleware.ts",
  ]),
  true,
);

assert.equal(requiresSecurityReview(["docs/platform-architecture.md"]), false);

const boundary = "apps/admin/src/lib/editorial-inventory-projection.test.ts";
assert.ok(
  reviewFiles(
    ["apps/admin/wrangler.toml"],
    () => `# Secrets: ${"A1".repeat(16)}.`,
  ).length > 0,
);
assert.deepEqual(
  reviewFiles([boundary], () => 'key: "content/public/writing/post.md",'),
  [],
);
assert.ok(
  reviewFiles(
    [boundary],
    () => `key: "content/public/writing/post.md", token: "${"a".repeat(32)}"`,
  ).length > 0,
);
assert.ok(reviewFiles([boundary], () => `key: "${"a".repeat(32)}"`).length > 0);
assert.deepEqual(
  reviewFiles(
    ["apps/admin/wrangler.toml"],
    () => `ACCESS_POLICY_AUD = "${"a".repeat(64)}"`,
  ),
  [],
);
assert.ok(
  reviewFiles(
    ["apps/admin/wrangler.toml"],
    () => `ACCESS_TOKEN = "${"a".repeat(64)}"`,
  ).length > 0,
);
assert.ok(
  reviewFiles(
    ["apps/admin/wrangler.toml"],
    () => `# Secrets: ${"ghp_" + "a".repeat(30)}.`,
  ).length > 0,
);

const publicSqlMetadataAssignment =
  "  authority_" + "state = 'passkey_draft_save_no_publish';\n";

const fakeFiles = new Map([
  [
    ".github/workflows/review.yml",
    "env:\n  ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\n",
  ],
  [
    "scripts/example.ts",
    `const token = "${"sk-proj-" + "abcdefghijklmnopqrstuvwxyz"}";\n`,
  ],
  [
    "apps/admin/migrations/content-publication/0099_drop.sql",
    "-- rollback comment can say DELETE FROM safely\nDROP TABLE sessions;\n",
  ],
  [
    ".github/workflows/deploy.yml",
    "env:\n  CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
  ],
  [
    "packages/content/src/admin/operations.ts",
    `const operation = {
  authority_state: "source_truth_resolved_preview_only",
  current_value_ref: "published_page_content:newsletter_archive",
};
`,
  ],
  [
    "apps/admin/migrations/content-publication/0100_public_metadata.sql",
    publicSqlMetadataAssignment,
  ],
  [
    "packages/content/src/admin/runtime.ts",
    "  secret_" + "values_included: value.secret_values_included,\n",
  ],
  [
    "packages/lib/src/admin-control/dev-fixtures.ts",
    "  auth_" + 'model: "cloudflare-access-service-token-per-machine",\n',
  ],
  [
    "packages/lib/src/admin-control/types.ts",
    "  au" + "th: AdminControlAuthContract;\n",
  ],
  [
    "packages/lib/src/admin-control/unsafe.ts",
    "  au" + 'th: "abcdefghijklmnopqrstuvwxyz123456";\n',
  ],
  [
    "apps/admin/src/pages/auth/invite-safe.astro",
    'const inviteCode = Astro.url.searchParams.get("token") ?? "";\n',
  ],
  [
    "workers/state/src/control-plane-safe.ts",
    "const lane = submission.authority.lane;\n  authority: lane,\n",
  ],
]);

function readFake(file) {
  return fakeFiles.get(file) ?? "";
}

const findings = reviewFiles(
  [
    ".github/workflows/review.yml",
    "scripts/example.ts",
    "apps/admin/migrations/content-publication/0099_drop.sql",
    ".github/workflows/deploy.yml",
    "packages/content/src/admin/operations.ts",
    "packages/content/src/admin/runtime.ts",
    "packages/lib/src/admin-control/dev-fixtures.ts",
    "packages/lib/src/admin-control/types.ts",
    "packages/lib/src/admin-control/unsafe.ts",
    "apps/admin/src/pages/auth/invite-safe.astro",
    "workers/state/src/control-plane-safe.ts",
    "apps/admin/migrations/content-publication/0100_public_metadata.sql",
    "docs/archive/old.md",
  ],
  readFake,
);

assert.deepEqual(findings.map((finding) => finding.rule).sort(), [
  "anthropic-api-key",
  "drop-table",
  "inline-secret-assignment",
  "inline-secret-assignment",
  "openai-or-similar-key",
]);

assert.deepEqual(reviewFiles([".github/workflows/deploy.yml"], readFake), []);

const approvedDrop =
  "apps/admin/migrations/content-publication/0006_drop_draft_copies.sql";
const approvedDropSql = readFileSync(approvedDrop, "utf8");
const dropRules = (file, content) =>
  reviewFiles([file], () => content).map((finding) => finding.rule);

assert.deepEqual(dropRules(approvedDrop, approvedDropSql), []);
assert.deepEqual(
  dropRules(approvedDrop, `${approvedDropSql}DROP TABLE sessions;\n`),
  ["drop-table"],
);
assert.deepEqual(
  dropRules(
    "apps/admin/migrations/content-publication/0099_drop.sql",
    approvedDropSql,
  ),
  ["drop-table"],
);
