#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { protectionPayload, REQUIRED_CHECKS } from "./branch-protection.mjs";
import {
  parseD1SchemaResult,
  schemaFingerprint,
} from "./d1-schema-fingerprint.mjs";
import {
  assertConditionResult,
  selectedConditions,
} from "./d1-migration-conditions.mjs";
import { classifySql, loadManifest, sha256 } from "./migration-policy.mjs";
// Replays the golden release corpus, so test:release-policy runs it.
import "./path-manifest.test.mjs";
import {
  classifyRelease,
  githubOutputs,
  unclassifiedPaths,
} from "./release-policy.mjs";

const base = { sourceSha: "a".repeat(40), eventName: "pull_request" };

const previewAssetRelease = classifyRelease(
  ["M\tscripts/admin/preview-public-assets.mjs"],
  base,
);
assert.deepEqual(previewAssetRelease.deploy_targets, {
  www: false,
  admin: true,
});
assert.equal(previewAssetRelease.local_dev_changed, true);
assert.equal(previewAssetRelease.migration_preflight_required, false);

assert.equal(classifyRelease(["docs/release.md"], base).docs_only, true);
for (const path of [
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "docs/platform-architecture.md",
  "docs/design/admin-workspace/quiet-precision-delivery.md",
]) {
  const release = classifyRelease([`M\t${path}`], base);
  assert.equal(
    release.ci_policy_changed,
    true,
    `${path} must run guidance invariants`,
  );
  assert.match(githubOutputs(release), /^ci_policy_changed=true$/m, path);
  assert.equal(release.docs_only, true, path);
  assert.equal(release.risk, "none", path);
  assert.equal(
    Object.values(release.deploy_targets).some(Boolean),
    false,
    path,
  );
}
assert.equal(
  classifyRelease(["M\tdocs/release.md"], base).ci_policy_changed,
  false,
);
const canonicalContentRelease = classifyRelease(
  ["M\tcontent/public/pages/home.md", "A\tcontent/publication.json"],
  base,
);
assert.equal(canonicalContentRelease.docs_only, false);
assert.equal(canonicalContentRelease.risk, "automatic");
assert.equal(canonicalContentRelease.deploy_targets.www, true);
assert.equal(canonicalContentRelease.deploy_targets.admin, true);
assert.equal(
  classifyRelease(["M\tcontent/publication.json"], base).risk,
  "automatic",
);
assert.equal(
  classifyRelease(["M\tcontent/publication-other.json"], base).risk,
  "unknown",
);
const publisherKeyRelease = classifyRelease(
  ["A\t.github/editorial-publisher.pem"],
  base,
);
assert.equal(publisherKeyRelease.risk, "approval");
assert.equal(publisherKeyRelease.ci_policy_changed, true);
assert.equal(
  classifyRelease(["M\tdrizzle/seeds/public-content.json"], base).risk,
  "automatic",
);
assert.equal(
  classifyRelease(["M\tdrizzle/seeds/unreviewed.json"], base).risk,
  "unknown",
);
assert.equal(
  classifyRelease(["M\tapps/admin/src/pages/inbox.astro"], base).risk,
  "automatic",
);
assert.equal(classifyRelease(["M\t.nvmrc"], base).risk, "automatic");
const adminSolidRelease = classifyRelease(
  ["M\tapps/admin-solid/package.json"],
  base,
);
assert.equal(adminSolidRelease.risk, "approval");
assert.equal(
  Object.hasOwn(adminSolidRelease.deploy_targets, "admin_solid"),
  false,
);
assert.deepEqual(adminSolidRelease.reasons, [
  "protected surface: apps/admin-solid/package.json",
]);
assert.equal(
  classifyRelease(["A\tapps/admin/src/pages/new-route.astro"], base).risk,
  "approval",
);
assert.equal(
  classifyRelease(["M\tapps/admin/src/pages/auth/passkey.astro"], base).risk,
  "approval",
);
assert.equal(
  classifyRelease(["M\tapps/www/src/styles/global.css"], base)
    .migration_preflight_required,
  false,
);
assert.equal(
  classifyRelease(["M\tapps/admin/wrangler.toml"], base)
    .migration_preflight_required,
  true,
);
assert.equal(
  classifyRelease(["M\tworkers/newsletter/src/index.ts"], base).risk,
  "approval",
);
assert.equal(classifyRelease(["mystery/file.bin"], base).risk, "unknown");
for (const protectedPath of [
  "config/release-train.json",
  "apps/admin/migrations/content-publication/manifest.json",
  "scripts/ci/release-policy.mjs",
]) {
  assert.equal(
    classifyRelease([`M\t${protectedPath}`], base).risk,
    "approval",
    `${protectedPath} must remain a protected release surface`,
  );
}

const safeSql =
  "CREATE TABLE IF NOT EXISTS release_canary (id TEXT PRIMARY KEY);";
const safeFile = "0043_release_canary.sql";
const safeManifest = {
  bootstrap: {
    status: "pending_explicit_approval",
    automatic_remote_apply: false,
    baseline_through: "0042_admin_inbox_attention_contract.sql",
  },
  historical: [],
  migrations: [
    {
      file: safeFile,
      checksum: `sha256:${sha256(safeSql)}`,
      risk: "automatic",
      consumers: ["admin", "www"],
      preconditions: [{ sql: "SELECT 1 AS ok", expected: { ok: 1 } }],
      postconditions: [{ sql: "SELECT 1 AS ok", expected: { ok: 1 } }],
      rollback: "drop only before consumer deployment",
      schema_fingerprint_before: `sha256:${"1".repeat(64)}`,
      schema_fingerprint_after: `sha256:${"2".repeat(64)}`,
    },
  ],
};
const safeMigration = classifyRelease(
  [`A\tapps/admin/migrations/content-publication/${safeFile}`],
  {
    ...base,
    manifest: safeManifest,
    files: [safeFile],
    readFile: () => safeSql,
  },
);
assert.equal(safeMigration.migration_risk, "automatic");
assert.equal(safeMigration.remote_migration_allowed, false);
assert.equal(safeMigration.deploy_targets.admin, true);
assert.equal(safeMigration.deploy_targets.www, true);
assert.equal(safeMigration.database_schema_version, "0043");
assert.equal(safeMigration.migration_schema_before, `sha256:${"1".repeat(64)}`);
assert.equal(safeMigration.migration_schema_after, `sha256:${"2".repeat(64)}`);

// A-23: a release without a migration reports the highest migration
// production has applied, not the bootstrap baseline it was recorded after.
const cssOnly = ["M\tapps/www/src/styles/global.css"];
const appliedFile = "0044_release_canary_rows.sql";
const appliedRecord = { ...safeManifest.migrations[0], file: appliedFile };
const appliedManifest = {
  bootstrap: {
    status: "verified",
    automatic_remote_apply: true,
    baseline_through: "0043_admin_auth_v2.sql",
    schema_fingerprint: `sha256:${"1".repeat(64)}`,
  },
  historical: [],
  migrations: [appliedRecord],
};
const afterApplied = classifyRelease(cssOnly, {
  ...base,
  manifest: appliedManifest,
  files: [appliedFile],
  readFile: () => safeSql,
});
assert.equal(afterApplied.d1_changed, false);
assert.equal(afterApplied.database_schema_version, "0044");
assert.equal(afterApplied.migration_schema_before, `sha256:${"2".repeat(64)}`);
assert.equal(afterApplied.migration_schema_after, `sha256:${"2".repeat(64)}`);
const baselineOnly = classifyRelease(cssOnly, {
  ...base,
  manifest: { ...appliedManifest, migrations: [] },
  files: [],
});
assert.equal(baselineOnly.database_schema_version, "0043");
assert.equal(baselineOnly.migration_schema_after, `sha256:${"1".repeat(64)}`);

// A-23: an approval record never applies automatically, so a release merged
// after it keeps the previous applied version and fingerprint.
const heldApprovalFile = "0045_held_rewrite.sql";
const heldApprovalSql = "UPDATE release_canary SET id = id;";
const heldApprovalRecord = {
  ...safeManifest.migrations[0],
  file: heldApprovalFile,
  checksum: `sha256:${sha256(heldApprovalSql)}`,
  risk: "approval",
  schema_fingerprint_before: `sha256:${"2".repeat(64)}`,
  schema_fingerprint_after: `sha256:${"3".repeat(64)}`,
};
const behindHeldFile = "0046_release_canary_index.sql";
const behindHeldRecord = {
  ...safeManifest.migrations[0],
  file: behindHeldFile,
  schema_fingerprint_before: `sha256:${"3".repeat(64)}`,
  schema_fingerprint_after: `sha256:${"4".repeat(64)}`,
};
const heldReadFile = (path) =>
  path.endsWith(heldApprovalFile) ? heldApprovalSql : safeSql;
const approvalMerged = classifyRelease(cssOnly, {
  ...base,
  manifest: {
    ...appliedManifest,
    migrations: [appliedRecord, heldApprovalRecord],
  },
  files: [appliedFile, heldApprovalFile],
  readFile: heldReadFile,
});
assert.equal(approvalMerged.d1_changed, false);
assert.equal(
  approvalMerged.database_schema_version,
  "0044",
  "A-23: an approval migration merged but unapplied keeps the previous version",
);
assert.equal(approvalMerged.migration_schema_after, `sha256:${"2".repeat(64)}`);

// A-23: an automatic record behind a held approval record is held with it,
// because its own release stops on the pending approval record.
const heldChain = {
  ...appliedManifest,
  migrations: [behindHeldRecord, appliedRecord, heldApprovalRecord],
};
const behindHeld = classifyRelease(cssOnly, {
  ...base,
  manifest: heldChain,
  files: [appliedFile, heldApprovalFile, behindHeldFile],
  readFile: heldReadFile,
});
assert.equal(
  behindHeld.database_schema_version,
  "0044",
  "A-23: an automatic migration behind a held one is not applied",
);
assert.equal(behindHeld.migration_schema_after, `sha256:${"2".repeat(64)}`);
const heldChainRelease = classifyRelease(
  [`A\tapps/admin/migrations/content-publication/${behindHeldFile}`],
  {
    ...base,
    manifest: heldChain,
    files: [appliedFile, heldApprovalFile, behindHeldFile],
    readFile: heldReadFile,
  },
);
assert.equal(heldChainRelease.remote_migration_allowed, false);

// An approval record dated as applied by hand no longer holds a release. The
// release then checks production's ledger (d1-migration-state.mjs).
const handApplied = { ...heldApprovalRecord, applied: "2026-12-28" };
const handAppliedOptions = {
  ...base,
  manifest: { ...appliedManifest, migrations: [appliedRecord, handApplied] },
  files: [appliedFile, heldApprovalFile],
  readFile: heldReadFile,
};
const handAppliedRelease = classifyRelease(
  [`A\tapps/admin/migrations/content-publication/${heldApprovalFile}`],
  handAppliedOptions,
);
assert.equal(handAppliedRelease.migration_risk, "approval");
assert.equal(handAppliedRelease.remote_migration_allowed, true);
assert.equal(
  classifyRelease(cssOnly, handAppliedOptions).database_schema_version,
  "0045",
);
for (const record of [
  { ...handApplied, applied: "yes" },
  { ...appliedRecord, applied: "2026-12-28" },
])
  assert.throws(
    () =>
      classifyRelease(
        [`A\tapps/admin/migrations/content-publication/${record.file}`],
        {
          ...base,
          manifest: { ...appliedManifest, migrations: [record] },
          files: [record.file],
          readFile: heldReadFile,
        },
      ),
    /invalid applied date/,
  );

// A-23: after the approval file is applied under approval and a reviewed
// manifest change records it as history, the version advances.
const approvalRecorded = classifyRelease(cssOnly, {
  ...base,
  manifest: {
    ...appliedManifest,
    historical: [[heldApprovalFile, sha256(heldApprovalSql)]],
    migrations: [appliedRecord, behindHeldRecord],
  },
  files: [appliedFile, heldApprovalFile, behindHeldFile],
  readFile: heldReadFile,
});
assert.equal(approvalRecorded.database_schema_version, "0046");
assert.equal(
  approvalRecorded.migration_schema_after,
  `sha256:${"4".repeat(64)}`,
);

// A-23: when the highest applied file is a historical one past the
// baseline (an approval record recorded as history once applied), no
// fingerprint was captured for it: the release reports "unknown", never
// the baseline's fingerprint beside the later version.
const historyAtHead = classifyRelease(cssOnly, {
  ...base,
  manifest: {
    ...appliedManifest,
    historical: [[heldApprovalFile, sha256(heldApprovalSql)]],
    migrations: [appliedRecord],
  },
  files: [appliedFile, heldApprovalFile],
  readFile: heldReadFile,
});
assert.equal(historyAtHead.database_schema_version, "0045");
assert.equal(
  historyAtHead.migration_schema_after,
  "unknown",
  "A-23: a historical head with no captured fingerprint reads unknown",
);
assert.equal(historyAtHead.migration_schema_before, "unknown");
assert.notEqual(
  historyAtHead.migration_schema_after,
  appliedManifest.bootstrap.schema_fingerprint,
);

// A-23: without a verified ledger that applies automatic records, no record
// applies on its own, so the version stays at the baseline.
const unverifiedLedger = classifyRelease(cssOnly, {
  ...base,
  manifest: {
    ...safeManifest,
    bootstrap: {
      ...safeManifest.bootstrap,
      schema_fingerprint: `sha256:${"1".repeat(64)}`,
    },
  },
  files: [safeFile],
  readFile: () => safeSql,
});
assert.equal(unverifiedLedger.database_schema_version, "0042");
assert.equal(
  unverifiedLedger.migration_schema_after,
  `sha256:${"1".repeat(64)}`,
);

// A-23: the repository manifest reports the newest file on disk below its
// first held record.
const repositoryManifest = loadManifest();
const firstHeldRecord = [...repositoryManifest.migrations]
  .sort((a, b) => a.file.localeCompare(b.file))
  .find((record) => record.risk !== "automatic" && !record.applied);
const appliedOnDisk = readdirSync("apps/admin/migrations/content-publication")
  .filter((file) => /^\d{4}_.+\.sql$/.test(file))
  .filter((file) => !firstHeldRecord || file < firstHeldRecord.file)
  .sort()
  .at(-1)
  .slice(0, 4);
const repositoryRelease = classifyRelease(cssOnly, base);
assert.match(repositoryRelease.database_schema_version, /^\d{4}$/);
assert.equal(
  repositoryRelease.database_schema_version,
  appliedOnDisk,
  "the repository manifest reports its newest applied migration",
);

const heldFile = "0042_held_rewrite.sql";
const heldSql = "UPDATE release_canary SET id = id;";
const mixedPendingManifest = {
  ...safeManifest,
  bootstrap: {
    ...safeManifest.bootstrap,
    status: "verified",
    automatic_remote_apply: true,
  },
  migrations: [
    {
      ...safeManifest.migrations[0],
      file: heldFile,
      checksum: `sha256:${sha256(heldSql)}`,
      risk: "approval",
    },
    safeManifest.migrations[0],
  ],
};
const heldThenSafe = classifyRelease(
  [`A\tapps/admin/migrations/content-publication/${safeFile}`],
  {
    ...base,
    manifest: mixedPendingManifest,
    files: [heldFile, safeFile],
    readFile: (path) => (path.endsWith(heldFile) ? heldSql : safeSql),
  },
);
assert.equal(heldThenSafe.migration_risk, "approval");
assert.equal(heldThenSafe.remote_migration_allowed, false);
assert.match(
  heldThenSafe.reasons.join("\n"),
  /0042_held_rewrite\.sql: approval \(pending\)/,
);

const removedMigration = classifyRelease(
  [
    "D\tapps/admin/migrations/content-publication/0044_public_identity_systems.sql",
  ],
  base,
);
assert.equal(removedMigration.risk, "approval");
assert.equal(removedMigration.d1_changed, true);
assert.equal(removedMigration.migration_risk, "approval");
assert.equal(removedMigration.remote_migration_allowed, false);
assert.deepEqual(removedMigration.reasons, [
  "0044_public_identity_systems.sql: removed migration",
]);

assert.throws(
  () =>
    classifyRelease(
      [`A\tapps/admin/migrations/content-publication/${safeFile}`],
      {
        ...base,
        manifest: {
          ...safeManifest,
          migrations: [
            {
              ...safeManifest.migrations[0],
              checksum: `sha256:${"0".repeat(64)}`,
            },
          ],
        },
        files: [safeFile],
        readFile: () => safeSql,
      },
    ),
  /checksum does not match/,
);

assert.throws(
  () =>
    classifyRelease(
      [`A\tapps/admin/migrations/content-publication/${safeFile}`],
      {
        ...base,
        manifest: {
          ...safeManifest,
          migrations: [
            {
              ...safeManifest.migrations[0],
              schema_fingerprint_after: "not-a-fingerprint",
            },
          ],
        },
        files: [safeFile],
        readFile: () => safeSql,
      },
    ),
  /invalid schema_fingerprint_after/,
);

const pendingFingerprintManifest = {
  ...safeManifest,
  migrations: [
    {
      ...safeManifest.migrations[0],
      schema_fingerprint_before: "pending_bootstrap",
      schema_fingerprint_after: "pending_bootstrap",
    },
  ],
};
assert.doesNotThrow(() =>
  classifyRelease(
    [`A\tapps/admin/migrations/content-publication/${safeFile}`],
    {
      ...base,
      manifest: pendingFingerprintManifest,
      files: [safeFile],
      readFile: () => safeSql,
    },
  ),
);
assert.throws(
  () =>
    classifyRelease(
      [`A\tapps/admin/migrations/content-publication/${safeFile}`],
      {
        ...base,
        manifest: {
          ...pendingFingerprintManifest,
          bootstrap: {
            ...pendingFingerprintManifest.bootstrap,
            status: "verified",
          },
        },
        files: [safeFile],
        readFile: () => safeSql,
      },
    ),
  /must pin schema fingerprints after bootstrap verification/,
);

assert.equal(
  classifySql("CREATE TABLE IF NOT EXISTS canary (id TEXT PRIMARY KEY);"),
  "automatic",
);
assert.equal(
  classifySql("CREATE INDEX IF NOT EXISTS idx_canary ON canary(id);"),
  "automatic",
);
assert.equal(classifySql("DELETE FROM canary;"), "approval");
assert.equal(classifySql("UPDATE canary SET id = 'x';"), "approval");
assert.equal(classifySql("VACUUM;"), "unknown");

const protection = protectionPayload();
assert.deepEqual(REQUIRED_CHECKS, [
  "Build, lint, typecheck, test",
  "Security Review",
]);
assert.equal(protection.required_status_checks.strict, true);
assert.deepEqual(protection.required_status_checks.contexts, REQUIRED_CHECKS);
assert.notEqual(
  protection.required_pull_request_reviews,
  null,
  "pull requests remain required even without mandatory human approval",
);
assert.deepEqual(protection.required_pull_request_reviews, {
  required_approving_review_count: 0,
  dismiss_stale_reviews: false,
  require_code_owner_reviews: false,
  require_last_push_approval: false,
  bypass_pull_request_allowances: { users: [], teams: [], apps: [] },
});
assert.equal(protection.required_conversation_resolution, true);
assert.equal(protection.enforce_admins, true);
assert.equal(protection.allow_force_pushes, false);
assert.equal(protection.allow_deletions, false);

assert.equal(
  selectedConditions(
    safeManifest,
    [`A\tapps/admin/migrations/content-publication/${safeFile}`],
    "postconditions",
  ).length,
  1,
);
assert.equal(
  selectedConditions(safeManifest, "all-pending", "postconditions").length,
  1,
);
assert.doesNotThrow(() =>
  assertConditionResult({ file: safeFile, expected: { ok: 1 } }, [
    { success: true, results: [{ ok: 1 }], meta: { rows_written: 0 } },
  ]),
);

const schemaRows = [
  {
    type: "table",
    name: "canary",
    tbl_name: "canary",
    sql: "CREATE  TABLE canary ( id TEXT )",
  },
];
assert.equal(schemaFingerprint(schemaRows), schemaFingerprint([...schemaRows]));
assert.deepEqual(
  parseD1SchemaResult([
    { success: true, results: schemaRows, meta: { rows_written: 0 } },
  ]),
  schemaRows,
);
assert.throws(
  () =>
    parseD1SchemaResult([
      { success: true, results: schemaRows, meta: { rows_written: 1 } },
    ]),
  /unexpectedly wrote rows/,
);

console.log("release policy tests passed");

for (const path of [".gitignore", ".prettierignore"]) {
  const release = classifyRelease([`M\t${path}`], base);
  assert.equal(release.risk, "automatic");
  assert.equal(release.ci_policy_changed, true);
  assert.equal(Object.values(release.deploy_targets).some(Boolean), false);
}
// A knip config change is CI policy with no deploy; unknown would fail Classify and deploy.
const knipConfig = classifyRelease(["M\tknip.jsonc"], base);
assert.equal(knipConfig.risk, "automatic");
assert.equal(knipConfig.ci_policy_changed, true);
assert.equal(Object.values(knipConfig.deploy_targets).some(Boolean), false);
for (const path of ["knip.json", "knip.jsonc.bak", "config-knip.jsonc"]) {
  assert.equal(classifyRelease([`A\t${path}`], base).risk, "unknown", path);
}
for (const path of ["e2e.www.config.ts", "e2e.admin.config.ts"]) {
  const release = classifyRelease([`A\t${path}`], base);
  assert.equal(release.risk, "automatic", path);
  assert.equal(
    Object.values(release.deploy_targets).some(Boolean),
    false,
    path,
  );
  assert.equal(release.public_browser_changed, path === "e2e.www.config.ts");
}
for (const path of [
  "scripts/ci/public-e2e-server.mjs",
  "apps/www/test/e2e/public-journeys.e2e.ts",
  "scripts/content/seed-content-d1.mjs",
  "package.json",
  "pnpm-lock.yaml",
]) {
  const release = classifyRelease([`M\t${path}`], base);
  assert.equal(release.public_browser_changed, true, path);
  assert.equal(
    release.deploy_targets.www,
    /^(?:apps\/www|scripts\/content)\//.test(path),
    path,
  );
}
assert.equal(
  classifyRelease(["A\te2e.production.config.ts"], base).risk,
  "unknown",
);
// The public CMS reader consumes these shared modules, so a change deploys
// www and runs the browser gate. Exercise both for changes to its reader and
// source parsing dependencies.
for (const path of [
  "packages/content/src/editorial/direct-publication.ts",
  "packages/content/src/editorial/publication-contract.ts",
  "packages/content/src/editorial/source.ts",
  "packages/content/src/editorial/markdown.ts",
]) {
  for (const status of ["A", "M", "D"]) {
    const release = classifyRelease([`${status}\t${path}`], base);
    assert.equal(release.public_browser_changed, true, `${status} ${path}`);
    assert.equal(release.deploy_targets.www, true, `${status} ${path}`);
  }
}
assert.equal(
  classifyRelease(["M\tapps/admin/src/components/astryx/RecordPanel.tsx"], base)
    .public_browser_changed,
  false,
  "admin-only UI changes do not select the public browser suite",
);
const astryxPatch = classifyRelease(
  ["M\tpatches/@astryxdesign__core@0.4.6.patch"],
  base,
);
assert.equal(astryxPatch.risk, "automatic");
assert.equal(astryxPatch.ci_policy_changed, true);
assert.deepEqual(astryxPatch.deploy_targets, {
  www: false,
  admin: true,
});
// Shared Astro build integrations change both app bundles.
for (const path of [
  "config/astro/advisory-guard.mjs",
  "config/astro/advisory-guard.test.mjs",
]) {
  const astroConfig = classifyRelease([`M\t${path}`], base);
  assert.notEqual(astroConfig.risk, "unknown", path);
  assert.equal(astroConfig.risk, "automatic", path);
  assert.equal(astroConfig.docs_only, false, path);
  assert.equal(astroConfig.ci_policy_changed, true, path);
  assert.deepEqual(
    astroConfig.deploy_targets,
    {
      www: true,
      admin: true,
    },
    path,
  );
}
const typescriptConfig = classifyRelease(
  ["M\tconfig/typescript/base.json"],
  base,
);
assert.equal(typescriptConfig.deploy_targets.www, false);
assert.equal(typescriptConfig.deploy_targets.admin, false);
assert.equal(
  classifyRelease(["A\tconfig/astronomy/other.mjs"], base).deploy_targets.www,
  false,
);

for (const path of [
  "patches/@astryxdesign__core@0.4.7.patch",
  "patches/other.patch",
  ".gitignore-extra",
  ".prettierignore/other",
]) {
  assert.equal(classifyRelease([`A\t${path}`], base).risk, "unknown");
}

// Publication contracts need a local replay but apply nothing by themselves.
for (const path of [
  "packages/content/src/editorial/direct-publication.ts",
  "packages/content/src/editorial/publication-contract.ts",
  "scripts/ci/content-publication-migration-proof.mjs",
]) {
  const publication = classifyRelease([`M\t${path}`], base);
  assert.equal(publication.migration_preflight_required, true, path);
  assert.equal(publication.d1_changed, false, path);
  assert.equal(publication.remote_migration_allowed, false, path);
  assert.deepEqual(publication.migration_consumers, [], path);
}

const localEnvironment = classifyRelease(
  ["M\t.codex/environments/environment.toml"],
  base,
);
assert.equal(localEnvironment.risk, "automatic");
assert.equal(localEnvironment.local_dev_changed, true);
assert.ok(
  Object.values(localEnvironment.deploy_targets).every(
    (value) => value === false,
  ),
);
assert.equal(
  classifyRelease(["M\t.codex/secrets.toml"], base).risk,
  "approval",
);

assert.equal(
  classifyRelease(["M\t.codex/unrecognized.toml"], base).risk,
  "unknown",
);

// Moving a harness out of its exact matched path still changes that harness.
for (const status of ["R100", "R075", "C100"]) {
  for (const [from, to] of [
    ["scripts/ci/public-e2e-server.mjs", "scripts/ci/renamed-server.mjs"],
    [
      "scripts/ci/public-e2e-migrations.mjs",
      "scripts/ci/renamed-migrations.mjs",
    ],
    ["scripts/ci/renamed-server.mjs", "scripts/ci/public-e2e-server.mjs"],
    ["e2e.www.config.ts", "docs/old-config.md"],
  ]) {
    const release = classifyRelease([`${status}\t${from}\t${to}`], base);
    assert.equal(
      release.public_browser_changed,
      true,
      `${status} ${from} -> ${to}`,
    );
    assert.equal(release.ci_policy_changed, true);
    assert.equal(release.docs_only, false);
  }
}
const movedPublicRoute = classifyRelease(
  ["R100\tapps/www/src/pages/example.astro\tdocs/example.md"],
  base,
);
assert.equal(movedPublicRoute.deploy_targets.www, true);
assert.equal(movedPublicRoute.risk, "approval");
assert.equal(movedPublicRoute.docs_only, false);
const movedMigration = classifyRelease(
  [
    "R100\tapps/admin/migrations/content-publication/0044_public_identity_systems.sql\tdocs/old-migration.sql",
  ],
  base,
);
assert.equal(movedMigration.migration_risk, "approval");
assert.equal(movedMigration.remote_migration_allowed, false);
assert.ok(
  movedMigration.reasons.includes(
    "0044_public_identity_systems.sql: removed migration",
  ),
);

for (const path of [
  ".codex/config.toml",
  ".claude/settings.json",
  ".claude/launch.json",
]) {
  const release = classifyRelease([`M\t${path}`], base);
  assert.equal(release.risk, "automatic");
  assert.equal(release.local_dev_changed, true);
  assert.equal(Object.values(release.deploy_targets).some(Boolean), false);
}
assert.equal(
  classifyRelease(["M\t.claude/credentials.json"], base).risk,
  "approval",
);
assert.equal(
  classifyRelease(["M\t.claude/settings.local.json"], base).risk,
  "unknown",
);

// Fail closed: every tracked path has a deliberate rule, so Classify release
// fails only for paths no rule names yet. Historical migrations still throw.
const trackedPaths = execFileSync("git", ["ls-files", "-z"], {
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean);
assert.ok(trackedPaths.length > 1000, "git ls-files must list the repository");
const unclassifiedTracked = [];
for (const status of ["M", "A", "D"]) {
  for (const path of trackedPaths) {
    try {
      const release = classifyRelease([`${status}\t${path}`], base);
      if (release.risk === "unknown")
        unclassifiedTracked.push(`${status} ${path}`);
    } catch (error) {
      const historicalMigration =
        /^apps\/admin\/migrations\/content-publication\/\d{4}_.+\.sql$/.test(
          path,
        ) && /^historical migration cannot be changed: /.test(error.message);
      if (!historicalMigration) throw error;
    }
  }
}
assert.deepEqual(unclassifiedTracked, [], "tracked paths must not be unknown");
assert.deepEqual(
  unclassifiedPaths(trackedPaths.map((path) => `M\t${path}`)),
  [],
);

// The 14 tracked files that classified unknown before each have a rule.
const formerlyUnknown = {
  ".editorconfig": {},
  ".env.example": { risk: "approval" },
  ".github/dependabot.yml": {},
  ".husky/pre-commit": {},
  ".npmrc": { ciPolicy: true, publicBrowser: true },
  ".posthog-events.json": {},
  ".prettierrc": { ciPolicy: true },
  ".vscode/extensions.json": {},
  ".vscode/settings.json": {},
  ".worktreeinclude": { risk: "approval" },
  "drizzle.config.ts": {},
  "drizzle/meta/_journal.json": {},
  "solo.yml": {},
  "tsconfig.json": { ciPolicy: true },
};
for (const [path, expected] of Object.entries(formerlyUnknown)) {
  for (const status of ["M", "A", "D"]) {
    const label = `${status} ${path}`;
    const release = classifyRelease([`${status}\t${path}`], base);
    assert.equal(release.risk, expected.risk ?? "automatic", label);
    assert.equal(release.docs_only, false, label);
    assert.equal(release.ci_policy_changed, Boolean(expected.ciPolicy), label);
    assert.equal(
      release.public_browser_changed,
      Boolean(expected.publicBrowser),
      label,
    );
    assert.equal(release.local_dev_changed, false, label);
    assert.equal(
      release.migration_preflight_required,
      Boolean(expected.preflight),
      label,
    );
    assert.equal(release.d1_changed, false, label);
    assert.equal(
      Object.values(release.deploy_targets).some(Boolean),
      false,
      label,
    );
  }
}

// .worktreeinclude names the secret files copied into agent worktrees: any
// change needs approval, alone or beside automatic and docs-only paths.
for (const lines of [
  ["M\t.worktreeinclude"],
  ["A\t.worktreeinclude"],
  ["D\t.worktreeinclude"],
  ["M\t.worktreeinclude", "M\tdocs/local-development.md"],
  ["M\tapps/www/src/components/Footer.astro", "M\t.worktreeinclude"],
  ["R100\t.worktreeinclude\tdocs/worktreeinclude.md"],
  ["R100\tscripts/dev/worktree-files.txt\t.worktreeinclude"],
]) {
  const release = classifyRelease(lines, base);
  assert.equal(release.risk, "approval", lines.join(" "));
  assert.ok(
    release.reasons.includes("protected surface: .worktreeinclude"),
    lines.join(" "),
  );
  assert.deepEqual(unclassifiedPaths(lines), [], lines.join(" "));
}
// An unclassified sibling still wins over its approval.
assert.equal(
  classifyRelease(["M\t.worktreeinclude", "A\tnotes.txt"], base).risk,
  "unknown",
);

// Novel siblings of those rules still have no rule and must stay unknown.
for (const path of [
  "c1c4-probe-unclassified.txt",
  "notes.txt",
  "scratch.mjs",
  ".codex-workspaces/agent/",
  ".local/admin-preview/log.txt",
  ".env",
  ".env.local",
  ".env.production",
  ".env.example.bak",
  ".npmrc.bak",
  ".prettierrc.json",
  ".prettierrc.mjs",
  ".editorconfig.local",
  ".worktreeinclude.bak",
  ".posthog-events.json.bak",
  "tsconfig.base.json",
  "tsconfig.json.bak",
  "apps/tsconfig.json",
  ".github/dependabot.yaml",
  ".github/actions/guard/action.yml",
  ".husky/pre-push",
  ".vscode/launch.json",
  ".vscode/settings.local.json",
  "drizzle.config.js",
  "drizzle.config.ts.bak",
  "drizzle/meta/0001_snapshot.json",
  "drizzle/meta/_journal.json.bak",
  "solo.yaml",
  "solo.yml.bak",
  "mystery/file.bin",
]) {
  for (const status of ["M", "A", "D"]) {
    const release = classifyRelease([`${status}\t${path}`], base);
    assert.equal(release.risk, "unknown", `${status} ${path}`);
    assert.ok(
      release.reasons.includes(`unclassified path: ${path}`),
      `${status} ${path}`,
    );
    assert.deepEqual(unclassifiedPaths([`${status}\t${path}`]), [path]);
  }
}

// An unclassified path stays unknown whatever sorts before or after it.
const a1Diff = [
  "M\t.github/workflows/ci.yml",
  "M\tscripts/ci/check-changed-scope.mjs",
  "M\tscripts/ci/check-changed-scope.test.mjs",
  "M\tscripts/ci/release-policy.mjs",
  "M\tscripts/ci/release-policy.test.mjs",
  "M\tscripts/ci/workflow-inventory.test.mjs",
];
const a1Release = classifyRelease(a1Diff, base);
assert.equal(a1Release.risk, "approval");
assert.equal(a1Release.ci_policy_changed, true);
assert.equal(Object.values(a1Release.deploy_targets).some(Boolean), false);
for (const lines of [
  ["A\tc1c4-probe-unclassified.txt", "M\tscripts/ci/release-policy.mjs"],
  ["M\tscripts/ci/release-policy.mjs", "A\tc1c4-probe-unclassified.txt"],
  ["A\tnotes.txt", "M\tdocs/release.md"],
  ["M\tdocs/release.md", "A\tnotes.txt"],
  ["A\tnotes.txt", "M\tapps/admin/src/middleware.ts"],
  ["R100\tapps/www/src/pages/example.astro\tnotes.txt"],
  // The probe commit's diff in git's path order.
  [a1Diff[0], "A\tc1c4-probe-unclassified.txt", ...a1Diff.slice(1)],
]) {
  const release = classifyRelease(lines, base);
  assert.equal(release.risk, "unknown", lines.join(" "));
  assert.equal(release.docs_only, false, lines.join(" "));
  assert.equal(
    release.reasons.filter((reason) => reason.startsWith("unclassified path: "))
      .length,
    1,
    lines.join(" "),
  );
}

console.log("release policy fail-closed tests passed");

// Coverage closure: each file a build, a runtime or a CI suite reads selects
// the deploy target or the CI step that depends on it, under M, A and D.
function expectRelease(lines, expected) {
  const label = lines.join(" ");
  const release = classifyRelease(lines, base);
  assert.equal(release.risk, expected.risk ?? "automatic", label);
  assert.deepEqual(
    Object.entries(release.deploy_targets)
      .filter(([, selected]) => selected)
      .map(([target]) => target),
    expected.targets ?? [],
    label,
  );
  for (const [key, output] of [
    ["preflight", "migration_preflight_required"],
    ["ciPolicy", "ci_policy_changed"],
    ["publicBrowser", "public_browser_changed"],
    ["localDev", "local_dev_changed"],
    ["docsOnly", "docs_only"],
  ])
    assert.equal(
      release[output],
      Boolean(expected[key]),
      `${label}: ${output}`,
    );
  assert.deepEqual(unclassifiedPaths(lines), [], label);
  return release;
}

const bothApps = ["www", "admin"];
const coverage = {
  // The shared runtime contract deploys every app and worker that depends on it.
  "packages/runtime-contract/package.json": {
    risk: "approval",
    targets: bothApps,
  },
  "packages/runtime-contract/src/index.ts": {
    risk: "approval",
    targets: bothApps,
  },
  "packages/runtime-contract/README.md": { risk: "none", docsOnly: true },
  // www reads the editorial contracts and the content dist build.
  "packages/content/src/editorial/source.ts": {
    targets: bothApps,
    publicBrowser: true,
  },
  "packages/content/src/editorial/record.ts": {
    targets: bothApps,
    publicBrowser: true,
  },
  "packages/content/src/editorial/snapshot.test.ts": {
    targets: bothApps,
    publicBrowser: true,
  },
  "packages/content/src/editorial/layout.ts": {
    targets: bothApps,
    publicBrowser: true,
  },
  "packages/content/src/editorial/direct-publication.ts": {
    targets: bothApps,
    publicBrowser: true,
    preflight: true,
  },
  "packages/content/src/astro-adapter.ts": { targets: bothApps },
  "packages/content/tsconfig.json": { targets: bothApps },
  "packages/content/package.json": { targets: bothApps },
  // Every other content source file falls back to both apps, so a module www
  // starts importing deploys www before the import walk can see it.
  "packages/content/src/index.ts": { targets: bothApps },
  "packages/content/src/new.ts": { targets: bothApps },
  "packages/content/src/new/a.ts": { targets: bothApps },
  "packages/content/src/adminx/a.ts": { targets: bothApps },
  // www may not import the admin entrypoints, and the package's test config
  // is no build input.
  "packages/content/src/admin/content.ts": { targets: ["admin"] },
  "packages/content/src/admin/new/a.ts": { targets: ["admin"] },
  "packages/content/vitest.config.ts": { targets: ["admin"] },
  // Content scripts run in both builds.
  "scripts/content/generate-public-content.mjs": { targets: bothApps },
  "scripts/content/content-d1-seed.mjs": {
    targets: bothApps,
    publicBrowser: true,
  },
  "scripts/content/seed-content-d1.mjs": {
    targets: bothApps,
    publicBrowser: true,
  },
  "scripts/content/new.mjs": { targets: bothApps },
  // The drizzle model runs migration preflight and deploys nothing; the
  // rest of packages/lib still deploys admin.
  "packages/lib/src/db/schema.ts": { preflight: true },
  "packages/lib/src/db/new.ts": { preflight: true },
  "packages/lib/src/admin-control/index.ts": { targets: ["admin"] },
  "packages/lib/src/cms/index.ts": { targets: ["admin"] },
  // Docs that CI suites read run those suites.
  "docs/worker-inventory.md": { risk: "none", ciPolicy: true, docsOnly: true },
  "docs/local-admin-preview-thread-prompt.md": {
    risk: "none",
    localDev: true,
    docsOnly: true,
  },
  "AGENTS.md": { risk: "none", ciPolicy: true, localDev: true, docsOnly: true },
  "CLAUDE.md": { risk: "none", ciPolicy: true, localDev: true, docsOnly: true },
  "scripts/admin/admin-preview.mjs": { localDev: true },
  "scripts/admin/admin-preview-env.mjs": { localDev: true },
  "scripts/admin/new.mjs": { localDev: true },
  // Scripts the app builds import or run select those apps.
  "scripts/dev/admin-preview-identity.mjs": {
    targets: bothApps,
    localDev: true,
  },
  "scripts/dev/review-state.mjs": { targets: bothApps, localDev: true },
  "scripts/dev/public-content-hot-reload.mjs": {
    targets: ["admin"],
    localDev: true,
  },
  "scripts/dev/editorial-public-assets.mjs": {
    targets: ["admin"],
    localDev: true,
  },
  "scripts/dev/admin-local-owner-host.mjs": {
    targets: ["admin"],
    localDev: true,
  },
  "scripts/dev/editorial-updates.mjs": { targets: ["admin"], localDev: true },
  "scripts/ci/admin-route-inventory.mjs": {
    targets: ["admin"],
    ciPolicy: true,
  },
  "scripts/ci/public-built-output.test.mjs": {
    targets: ["www"],
    ciPolicy: true,
  },
  // Siblings of those rules do not inherit them. A content sibling takes
  // only the source fallback, not the editorial browser suite.
  "packages/runtime-contractx/a.ts": {},
  "packages/content/src/editorialx/a.ts": { targets: bothApps },
  "packages/lib/src/dbx/a.ts": { targets: ["admin"] },
  "packages/lib/src/db.ts": { targets: ["admin"] },
  "scripts/contentx/a.mjs": {},
  "scripts/adminx/a.mjs": {},
  "scripts/dev/dev-servers.mjs": { localDev: true },
  "scripts/dev/review-state.mjs.bak": { localDev: true },
  "docs/worker-inventory.md.bak": { risk: "none", docsOnly: true },
  "docs/local-admin-preview-thread-prompt.md.bak": {
    risk: "none",
    docsOnly: true,
  },
};
for (const [path, expected] of Object.entries(coverage)) {
  for (const status of ["M", "A", "D"]) {
    const release = expectRelease([`${status}\t${path}`], expected);
    if (expected.risk === "approval")
      assert.ok(
        release.reasons.includes(`protected surface: ${path}`),
        `${status} ${path}`,
      );
  }
}

// The final db row decides only its own paths: a change beside it, or a
// rename out of it, still deploys admin.
expectRelease(
  ["M\tpackages/lib/src/db/schema.ts", "M\tpackages/lib/src/cms/index.ts"],
  { targets: ["admin"], preflight: true },
);
expectRelease(
  ["R100\tpackages/lib/src/db/schema.ts\tpackages/lib/src/schema.ts"],
  { targets: ["admin"], preflight: true },
);
// The retired anipotts-db migrations and newsletter worker may leave without
// holding a release or selecting a deploy.
for (const path of [
  "drizzle/migrations/0001_service_registry.sql",
  "drizzle/migrations/manifest.json",
])
  expectRelease([`D\t${path}`], {});
expectRelease(["D\tworkers/newsletter/src/index.ts"], { risk: "approval" });
// 0003 was never applied, so moving it out of the ledger is no removal.
assert.equal(
  classifyRelease(
    [
      "R100\tapps/admin/migrations/content-publication/0003_recovery_fence.sql\tapps/admin/migrations/held/0003_recovery_fence.sql",
    ],
    base,
  ).d1_changed,
  false,
);

console.log("release policy coverage tests passed");
