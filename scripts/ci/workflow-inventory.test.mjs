#!/usr/bin/env node

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const WORKFLOW_DIR = ".github/workflows";
const ALLOWED_WORKFLOWS = [
  "ci.yml",
  "dependabot-automerge.yml",
  "deploy.yml",
  "preview.yml",
  "security-review.yml",
  "smoke.yml",
];

const BANNED_PATTERNS = [
  /ANTHROPIC_API_KEY/i,
  /CLAUDE_API_KEY/i,
  /anthropic-ai\/claude/i,
  /claude-code-action/i,
  /api\.anthropic\.com/i,
];

const workflowFiles = readdirSync(WORKFLOW_DIR)
  .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
  .sort();

const deployWorkflow = readFileSync(join(WORKFLOW_DIR, "deploy.yml"), "utf8");
const ciWorkflow = readFileSync(join(WORKFLOW_DIR, "ci.yml"), "utf8");
const ciJobs = parse(ciWorkflow).jobs;
// Fail closed: a failed or skipped classification turns the required check red
// at its first step. An unquoted `if: !cancelled()` is a YAML tag that parses
// to an empty condition, so compare the parsed value exactly.
assert.deepEqual(ciJobs.ci.needs, ["classify"]);
assert.equal(ciJobs.ci.if, "${{ !cancelled() }}");
assert.doesNotMatch(ciJobs.ci.if, /always\(\)/);
assert.equal(ciJobs.ci["continue-on-error"], undefined);
assert.equal(ciJobs.classify.if, undefined);
assert.equal(ciJobs.classify["continue-on-error"], undefined);
const [classificationGuard, ...laterCiSteps] = ciJobs.ci.steps;
assert.equal(
  classificationGuard.name,
  "Require successful release classification",
);
assert.equal(classificationGuard.if, undefined);
assert.equal(classificationGuard["continue-on-error"], undefined);
assert.equal(
  classificationGuard.env.CLASSIFY_RESULT,
  "${{ needs.classify.result }}",
);
assert.match(classificationGuard.run, /"\$CLASSIFY_RESULT" != "success"/);
assert.match(classificationGuard.run, /::error::/);
assert.match(classificationGuard.run, /exit 1/);
for (const step of laterCiSteps) {
  if (typeof step.if === "string")
    assert.doesNotMatch(
      step.if,
      /\b(?:always|failure|cancelled|success)\(\)/,
      `${step.name || step.uses} must stop after a failed classification guard`,
    );
  assert.equal(step["continue-on-error"], undefined);
}
assert.equal(
  ciJobs.classify.outputs.public_browser_changed,
  "${{ steps.release.outputs.public_browser_changed }}",
);
for (const name of [
  "Install public browser targets",
  "Validate local CMS runtime and public journeys",
]) {
  const step = ciJobs.ci.steps.find((candidate) => candidate.name === name);
  assert.ok(step, `${name} must exist`);
  assert.match(step.if, /needs\.classify\.outputs\.public_browser_changed/);
}
const browserInstaller = ciJobs.ci.steps.find(
  (step) => step.name === "Install public browser targets",
);
assert.equal(
  browserInstaller.run,
  "pnpm exec e2e-web install --with-deps chromium webkit",
  "browser CI must install the browser engine pinned by e2e-web",
);
const securityWorkflow = readFileSync(
  join(WORKFLOW_DIR, "security-review.yml"),
  "utf8",
);
const smokeWorkflow = readFileSync(join(WORKFLOW_DIR, "smoke.yml"), "utf8");
const smokeJob = parse(smokeWorkflow).jobs.smoke;
assert.equal(smokeJob.env.EXPECTED_SHA, "${{ inputs.commit_sha }}");
assert.equal(smokeJob.env.EXPECTED_SCHEMA, "${{ inputs.schema_version }}");
assert.equal(smokeJob.env.SMOKE_MODE, "${{ inputs.mode }}");
const smokeAuthority = smokeJob.steps.find(
  (step) => step.name === "Verify manual smoke authority",
);
assert.ok(smokeAuthority, "manual smoke must verify actor and branch");
assert.equal(smokeAuthority.env.EVENT_ACTOR, "${{ github.actor }}");
assert.equal(smokeAuthority.env.EVENT_REF, "${{ github.ref }}");
assert.ok(smokeAuthority.run.includes('test "$EVENT_ACTOR" = "anipotts"'));
assert.ok(smokeAuthority.run.includes('test "$EVENT_REF" = "refs/heads/main"'));
assert.ok(
  smokeAuthority.run.includes('[[ "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]]'),
);
assert.ok(
  smokeJob.steps.indexOf(smokeAuthority) <
    smokeJob.steps.findIndex((step) => step.uses === "actions/checkout@v7"),
  "manual smoke authority must be checked before repository code runs",
);
for (const step of smokeJob.steps) {
  if (typeof step.run === "string") {
    assert.equal(
      step.run.includes("${{ inputs."),
      false,
      `manual input must not be interpolated into shell code in ${step.name}`,
    );
  }
}
const codeRabbit = readFileSync(".coderabbit.yaml", "utf8");
assert.match(ciWorkflow, /types:.*ready_for_review/);
assert.match(
  securityWorkflow,
  /ref: \$\{\{ github.event.pull_request.head.sha \}\}/,
  "security review must inspect the same immutable PR head as build validation",
);
assert.ok(
  ciWorkflow.indexOf("node scripts/ci/check-build-drift.mjs") >
    ciWorkflow.indexOf("pnpm test:site-migrations"),
  "tracked-source drift must be checked after builds and migration validation",
);
assert.match(
  ciWorkflow,
  /name: Setup Node\n\s+if: github.event.pull_request.draft == false/,
);
assert.match(
  ciWorkflow,
  /name: Setup pnpm\n\s+if: github.event.pull_request.draft == false/,
);
assert.match(ciWorkflow, /name: Draft diff validation/);
assert.match(
  ciWorkflow,
  /name: Full validation requires ready for review[\s\S]*?exit 1/,
);

assert.deepEqual(
  workflowFiles,
  ALLOWED_WORKFLOWS,
  "workflow inventory drifted from the approved CI/CD set",
);
assert.ok(
  codeRabbit.includes("profile: chill") &&
    codeRabbit.includes("request_changes_workflow: false"),
  "CodeRabbit must stay advisory for low-risk solo-repository changes",
);
for (const protectedPath of [
  "apps/admin/src/{middleware.ts,lib/access-identity.ts,pages/auth/**}",
  "apps/admin/migrations/**",
  ".github/workflows/**",
]) {
  assert.ok(
    codeRabbit.includes(protectedPath),
    `CodeRabbit must retain focused review for ${protectedPath}`,
  );
}

assert.ok(
  deployWorkflow.includes("push:\n    branches: [main]"),
  "deploy workflow must promote path-filtered changes from merged main",
);
assert.equal(
  deployWorkflow.includes('- "**.md"'),
  false,
  "deploy workflow must not suppress canonical public Markdown",
);
for (const checkName of ["Build, lint, typecheck, test"]) {
  assert.ok(
    ciWorkflow.includes(`name: ${checkName}`),
    `ci.yml must report required check ${checkName}`,
  );
}
assert.equal(
  ciWorkflow.includes("name: Migration Preflight"),
  false,
  "migration preflight must be a fast path inside the stable CI summary",
);
assert.ok(
  ciWorkflow.includes(
    "needs.classify.outputs.migration_preflight_required == 'true'",
  ),
  "migration replay must run only for migration-owned paths",
);
for (const command of [
  "pnpm turbo build --affected",
  "pnpm turbo lint --affected",
  "pnpm turbo typecheck --affected",
  "pnpm turbo test --affected",
]) {
  assert.equal(
    ciWorkflow.split(command).length - 1,
    1,
    `${command} must run once`,
  );
}
assert.ok(
  ciWorkflow.includes("uses: oven-sh/setup-bun@v2") &&
    ciWorkflow.includes('bun-version: "1.3.4"'),
  "pull request validation must install the pinned Bun runtime when needed",
);
assert.equal(
  deployWorkflow.includes("uses: oven-sh/setup-bun@v2"),
  false,
  "deployment must not reinstall Bun after required PR validation",
);
assert.ok(
  securityWorkflow.includes("name: Security Review"),
  "security-review.yml must report the required security check",
);
assert.equal(
  /pull_request:\n\s+paths:/.test(securityWorkflow),
  false,
  "required security review must run for every pull request",
);
for (const forbiddenCeremony of [
  "/approve-release",
  "release-approved",
  "issue_comment:",
  "pull_request_review:",
  "Promotion Policy",
]) {
  assert.equal(
    ciWorkflow.includes(forbiddenCeremony),
    false,
    `workflow approval ceremony must not include ${forbiddenCeremony}`,
  );
}
assert.ok(
  deployWorkflow.includes("group: production-release"),
  "production releases must share one serialized concurrency group",
);
assert.ok(
  deployWorkflow.includes("cancel-in-progress: false"),
  "a newer release must not cancel an in-flight release",
);
assert.ok(
  deployWorkflow.includes("node scripts/ci/deployment-plan.mjs"),
  "deployment must compare live target state through the shared release classifier",
);
assert.equal(
  deployWorkflow.includes("pnpm validate"),
  false,
  "deployment must not rerun the full workspace after required PR validation",
);
assert.ok(
  deployWorkflow.includes(
    'admin_enabled=${policy.authenticated_admin_smoke === "enabled" || policy.editorial_admin_release === "enabled"}',
  ) && deployWorkflow.includes('[ "$ADMIN_ENABLED" != true ]'),
  "Admin deployment must retain its independently approved identity or editorial boundary gate",
);
assert.ok(
  deployWorkflow.includes(
    'automatic_migrations_enabled=${policy.automatic_migrations === "enabled_safe_additive"}',
  ) &&
    deployWorkflow.includes(
      "steps.gates.outputs.automatic_migrations_enabled != 'true'",
    ),
  "automatic D1 promotion must honor the release-train emergency hold",
);
for (const manualGuard of [
  'test "${{ github.ref }}" = "refs/heads/main"',
  'test "${{ github.actor }}" = "anipotts"',
  "APPROVED_SOURCE_SHA: ${{ inputs.source_sha }}",
  'test "$APPROVED_SOURCE_SHA" = "${{ github.sha }}"',
]) {
  assert.ok(
    deployWorkflow.includes(manualGuard),
    `manual deployment is missing exact authority guard ${manualGuard}`,
  );
}
assert.equal(
  deployWorkflow.includes('test "${{ inputs.source_sha }}"'),
  false,
  "manual source SHA must not be interpolated into shell code",
);
assert.ok(
  deployWorkflow.includes("d1 time-travel info"),
  "migration releases must capture a Time Travel bookmark",
);
const [releasePreflight, shipping] = deployWorkflow
  .split("  release:\n")[1]
  .split("  production:\n");
assert.ok(shipping, "the production job must follow release preflight");
assert.equal(
  releasePreflight.includes("secrets."),
  false,
  "preflight must not read production secrets",
);
assert.equal(
  releasePreflight.includes("--remote"),
  false,
  "preflight must not touch remote D1",
);
assert.ok(
  shipping.includes("environment: Production") &&
    shipping.includes("d1 migrations apply"),
  "remote migrations require the Production environment",
);
assert.equal(
  /d1\s+time-travel\s+restore/.test(deployWorkflow),
  false,
  "migration failures must never restore D1 automatically",
);
for (const workflow of [deployWorkflow, smokeWorkflow]) {
  assert.ok(
    workflow.includes("scripts/ci/release-smoke.mjs"),
    "deploy and manual smoke must share one smoke implementation",
  );
}

// A-33: every health smoke that names a release also names the schema
// version that release must report, and a forward deploy smoke takes it from
// the release job, never a literal.
for (const [file, workflow] of [
  ["deploy.yml", deployWorkflow],
  ["smoke.yml", smokeWorkflow],
]) {
  const smokes = workflow
    .split("\n")
    .filter((line) => line.includes("scripts/ci/release-smoke.mjs"));
  assert.ok(smokes.length > 0, `${file} must run the release smoke`);
  for (const line of smokes) {
    if (line.includes("--allow-unversioned")) continue;
    assert.match(
      line,
      /--expected-sha "[^"]+" --expected-schema "[^"]+"$/,
      `${file} smoke must pass an expected schema version: ${line.trim()}`,
    );
  }
}
const deployJobs = parse(deployWorkflow).jobs;
// GitHub asks for one approval per job that names the environment, so exactly
// one job may name it, and every production secret stays inside that job.
assert.deepEqual(
  Object.entries(deployJobs)
    .filter(([, job]) => job.environment !== undefined)
    .map(([name, job]) => [name, job.environment]),
  [["production", "Production"]],
  "one release must ask for exactly one approval",
);
for (const [name, job] of Object.entries(deployJobs)) {
  if (name === "production") continue;
  assert.equal(
    /secrets\s*[.[]|secrets:\s*inherit/.test(JSON.stringify(job)),
    false,
    `${name} must keep production credentials behind the protected environment`,
  );
}
assert.equal(
  JSON.stringify({ ...parse(deployWorkflow), jobs: null }).includes("secrets."),
  false,
  "workflow-wide settings must not read production secrets",
);
for (const step of deployJobs.production.steps)
  assert.equal(
    step["continue-on-error"],
    undefined,
    `${step.name || step.uses} must stop the release when it fails`,
  );
assert.equal(
  smokeJob.environment,
  "Production",
  "manual smoke credentials must wait for the protected environment",
);
const shipSteps = deployJobs.production.steps;
const shipStep = (name) => {
  const index = shipSteps.findIndex((step) => step.name === name);
  assert.ok(index >= 0, `the production job must have a step named ${name}`);
  return { ...shipSteps[index], index };
};
for (const target of ["www", "admin"]) {
  const forward = shipSteps.filter(
    (step) =>
      step.run?.includes(`release-smoke.mjs --target ${target}`) &&
      step.run.includes('--expected-sha "${{ github.sha }}"'),
  );
  assert.ok(forward.length > 0, `${target} must smoke its exact release`);
  for (const step of forward) {
    assert.ok(
      step.run.includes(
        '--expected-schema "${{ needs.release.outputs.database_schema_version }}"',
      ),
      `${step.name} must expect the release job's schema version`,
    );
  }
}

// A-33: the editorial admin path skips the /api/health smokes (Access has one
// human owner), so the deployed version's message names the release's schema
// and the editorial verify step compares it with the release job's output.
{
  const deploy = shipStep("Deploy admin");
  assert.match(
    deploy.with.command,
    /--message "release:\$\{\{ github\.sha \}\} schema:\$\{\{ needs\.release\.outputs\.database_schema_version \}\}"$/,
    "the admin version message must carry the release's schema version",
  );
  const verify = shipStep("Verify editorial release and owner boundary");
  assert.ok(
    verify.run.includes(
      'editorial-release-smoke.mjs verify "${{ github.sha }}" "${{ needs.release.outputs.database_schema_version }}"',
    ),
    "the editorial verify step must expect the release job's schema version",
  );
}

// The order is the safety property: verify the builds, record the live
// versions, migrate, then deploy each target and check www before admin.
{
  const order = [
    "Refuse a release older than production",
    "Verify the exact www build",
    "Verify the exact admin build",
    "Verify the admin bundle excludes the local owner",
    "Capture the live versions",
    "Reject production schema drift",
    "Capture D1 Time Travel bookmark",
    "Apply eligible D1 migrations",
    "Verify migrated schema fingerprint",
    "Deploy www",
    "Smoke exact www release",
    "Deploy admin",
    "Verify editorial release and owner boundary",
    "Restore every Worker this release changed",
  ].map((name) => shipStep(name).index);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "production steps must keep their order",
  );
  assert.equal(order.at(-1), shipSteps.length - 1, "restore must run last");

  const restore = shipStep("Restore every Worker this release changed");
  assert.match(
    restore.if,
    /^\(failure\(\) \|\| cancelled\(\)\) && steps\.capture\.outcome == 'success' && needs\.release\.outputs\.app_rollback_enabled == 'true'$/,
    "any failed or cancelled step after capture must restore production",
  );
  for (const step of shipSteps) {
    if (step.name === restore.name) continue;
    assert.doesNotMatch(
      step.if ?? "",
      /\b(?:always|failure|cancelled)\(\)/,
      `${step.name || step.uses} must not run after a failure`,
    );
  }
  for (const target of ["www", "admin"]) {
    const deploy = shipStep(`Deploy ${target}`);
    assert.equal(deploy.id, `deploy_${target}`);
    assert.equal(deploy.if, `needs.release.outputs.${target} == 'true'`);
    assert.equal(
      shipStep("Capture the live versions").env[target.toUpperCase()],
      `\${{ needs.release.outputs.${target} }}`,
    );
    assert.equal(
      restore.env[target.toUpperCase()],
      `\${{ steps.deploy_${target}.outcome }}`,
      `a failed release must restore ${target}`,
    );
  }
}
assert.deepEqual(deployJobs.production.needs, ["release"]);
assert.equal(
  deployJobs.production.if,
  "needs.release.outputs.ship == 'true'",
  "production must not run after a failed or cancelled release job",
);

// A finished run is the next release's baseline, so changes from a cancelled
// or failed release carry forward, and a held release may not finish green.
assert.equal(
  deployWorkflow.includes("github.event.before"),
  false,
  "a release must cover every change since the last one that shipped",
);
assert.match(deployWorkflow, /git diff --name-status "\$BASELINE_SHA"/);
assert.match(
  deployJobs["release-summary"].steps.find(
    (step) => step.if === "needs.release.outputs.held != ''",
  )?.run ?? "",
  /exit 1/,
  "a held release must not count as shipped",
);

// The one approved merge automation may hold write permissions, but only in
// its audited shape: Dependabot-only, no PR checkout or package execution,
// native auto-merge rather than a CLI merge, and no release approval ceremony.
const automerge = readFileSync(
  join(WORKFLOW_DIR, "dependabot-automerge.yml"),
  "utf8",
);
// GitHub refuses to start pull_request_target runs in public repositories.
assert.deepEqual(Object.keys(parse(automerge).on), ["pull_request"]);
// Under pull_request an action update would run its own new pins with the
// write token, so those PRs must never reach the job.
assert.match(
  parse(automerge).jobs.enable.if,
  /&& !startsWith\(github\.head_ref, 'dependabot\/github_actions\/'\)$/,
);
assert.match(
  automerge,
  /if: github\.event\.pull_request\.user\.login == 'dependabot\[bot\]'/,
);
assert.doesNotMatch(
  automerge,
  /actions\/checkout|pnpm (?:i|install)|npm (?:ci|install)|gh\s+pr\s+merge|\/approve-release|release-approved/,
);
assert.match(automerge, /enablePullRequestAutoMerge/);
for (const file of workflowFiles) {
  const body = readFileSync(join(WORKFLOW_DIR, file), "utf8");
  for (const [script] of body.matchAll(/scripts\/[\w./-]+\.mjs/g))
    assert.ok(existsSync(script), `${file} runs a missing script: ${script}`);
  assert.equal(
    file !== "dependabot-automerge.yml" &&
      /gh\s+pr\s+merge|\/approve-release|release-approved|pull-requests:\s*write|contents:\s*write/.test(
        body,
      ),
    false,
    `${file} must not merge or recreate an approval ceremony`,
  );
  for (const pattern of BANNED_PATTERNS) {
    assert.equal(
      pattern.test(body),
      false,
      `${file} includes disabled external LLM review hook ${pattern}`,
    );
  }
}

assert.match(
  ciWorkflow,
  /Validate migration inventory and replay[\s\S]*migration_preflight_required[\s\S]*pnpm test:content-publication-migration/,
  "publication schema replay must run in pre-merge migration validation",
);
