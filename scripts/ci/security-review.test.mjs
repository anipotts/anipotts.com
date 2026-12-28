#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isScanned, reviewFiles } from "./security-review.mjs";

for (const file of [
  ".github/workflows/deploy.yml",
  ".worktreeinclude",
  "apps/admin/src/lib/access-identity.ts",
  "apps/www/src/pages/index.astro",
  "patches/@astryxdesign__core@0.7.1.patch",
  "some/new/place.txt",
]) {
  assert.ok(isScanned(file));
  assert.ok(
    reviewFiles(
      [file],
      () => `const token = "${"ghp_" + "a".repeat(30)}";`,
    ).some((finding) => finding.rule === "github-token"),
    `literal credential must be detected in ${file}`,
  );
}
assert.equal(isScanned("docs/platform-architecture.md"), false);

// A scan that cries wolf gets ignored, so the whole repository passes it.
assert.deepEqual(
  reviewFiles(
    execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
      .split("\0")
      .filter(Boolean),
  ),
  [],
);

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
