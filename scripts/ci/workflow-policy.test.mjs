// The few workflow facts that keep production safe. Everything else about the
// workflows is free to change.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const DIR = ".github/workflows";
const text = Object.fromEntries(
  readdirSync(DIR).map((file) => [
    file,
    readFileSync(`${DIR}/${file}`, "utf8"),
  ]),
);
const workflows = Object.fromEntries(
  Object.entries(text).map(([file, source]) => [file, parse(source)]),
);
const jobs = Object.entries(workflows).flatMap(([file, { jobs }]) =>
  Object.entries(jobs).map(([id, job]) => ({ file, id, job })),
);
const reads = (value, name) =>
  new RegExp(`secrets\\s*[.[]\\s*['"]?${name}`).test(JSON.stringify(value));

test("one job holds the Production environment and every production secret", () => {
  const production = jobs.filter(({ job }) => job.environment !== undefined);
  assert.deepEqual(
    production.map(({ file, id, job }) => [file, id, job.environment]),
    [
      [
        "deploy.yml",
        "production",
        "${{ vars.AUTO_RELEASE == 'on' && needs.release.outputs.automatic == 'true' && 'Production auto' || 'Production' }}",
      ],
    ],
    "one approval per release, skipped only when the rule passes and Ani's switch is on",
  );
  const decide = workflows["deploy.yml"].jobs.release.steps.find(
    ({ id }) => id === "approval",
  );
  assert.match(
    decide.run,
    /git show "\$BASELINE:scripts\/ci\/release-approval\.mjs"/,
    "the last shipped rule decides, never the one being released",
  );
  for (const { file, id, job } of jobs) {
    if (id === "production") continue;
    const rest = JSON.stringify(job).replaceAll(
      "secrets.CLOUDFLARE_PREVIEW_TOKEN",
      "",
    );
    assert.equal(
      /secrets\s*[.[]|secrets"?:\s*"?inherit/.test(rest),
      false,
      `${file} ${id} must not read a production secret`,
    );
  }
  for (const [file, workflow] of Object.entries(workflows))
    assert.equal(
      reads({ ...workflow, jobs: null }, ""),
      false,
      `${file} must not share a secret with every job`,
    );
});

test("pull request code never meets a write token or a trusted event", () => {
  for (const [file, workflow] of Object.entries(workflows)) {
    for (const event of ["pull_request_target", "workflow_run"])
      assert.equal(event in workflow.on, false, `${file} uses ${event}`);
    assert.equal(workflow.permissions.contents, "read", file);
    assert.ok(
      Object.values(workflow.permissions).every((level) => level === "read"),
      file,
    );
  }
  for (const { file, id, job } of jobs) {
    const writes = Object.entries(job.permissions ?? {}).filter(
      ([, level]) => level === "write",
    );
    if (writes.length === 0) continue;
    assert.equal(
      job.steps.some((step) => step.uses?.startsWith("actions/checkout@")),
      false,
      `${file} ${id} can write, so it must not check out code`,
    );
  }
});

test("every action is pinned to a full commit", () => {
  const actions = readdirSync(".github/actions").map((name) =>
    readFileSync(`.github/actions/${name}/action.yml`, "utf8"),
  );
  for (const source of [...Object.values(text), ...actions])
    for (const [, ref] of source.matchAll(/^\s*(?:- )?uses: (\S+)/gm))
      if (!ref.startsWith("./")) assert.match(ref, /@[0-9a-f]{40}$/);
});

test("the required checks report on every pull request", () => {
  const { on, jobs: ci } = workflows["ci.yml"];
  assert.equal(on.pull_request, null, "no path or type filter");
  assert.equal(on.workflow_dispatch, null, "update.yml starts these checks");
  assert.equal(ci.security.name, "Security Review");
  assert.equal(ci.security.if, undefined);
  assert.equal(ci.ci.name, "Build, lint, typecheck, test");
  assert.equal(ci.ci.if, "always()", "a skipped required check passes");
  assert.deepEqual(
    ci.ci.needs,
    Object.keys(ci).filter(
      (id) => !["ci", "security", "dependabot"].includes(id),
    ),
  );
  assert.equal(
    ci.ci.steps[0].run.includes(
      `test "$RESULTS" = "${ci.ci.needs.map(() => "success").join(" ")}"`,
    ),
    true,
  );
  assert.deepEqual(ci.dependabot.needs, ["ci", "security"]);
  const [, protection, merge] = ci.dependabot.steps;
  assert.match(protection.run, /rules\/branches\/main/);
  assert.equal(protection.if, undefined);
  assert.match(merge.run, /--match-head-commit/);
  assert.match(ci.dependabot.if, /user\.login == 'dependabot\[bot\]'/);
  assert.match(
    ci.dependabot.if,
    /!startsWith\(github\.head_ref, 'dependabot\/github_actions\/'\)/,
  );
  for (const { file, id, job } of jobs)
    for (const step of [job, ...job.steps])
      assert.equal(step["continue-on-error"], undefined, `${file} ${id}`);
});

test("no workflow calls a paid review API or a missing script", () => {
  for (const [file, source] of Object.entries(text)) {
    assert.doesNotMatch(
      source,
      /ANTHROPIC_API_KEY|CLAUDE_API_KEY|anthropic-ai\/claude|claude-code-action|api\.anthropic\.com/i,
      file,
    );
    for (const [script] of source.matchAll(/scripts\/[\w./-]+\.mjs/g))
      assert.ok(existsSync(script), `${file} runs a missing ${script}`);
  }
});

test("a release verifies, records, migrates, deploys, checks, then restores", () => {
  const { steps } = workflows["deploy.yml"].jobs.production;
  const order = [
    "Refuse a release older than production",
    "Verify the exact www build",
    "Verify the exact admin build",
    "Capture the live versions",
    "Refuse to rehearse with anything but the live commit",
    "Reject production schema drift",
    "Capture D1 Time Travel bookmark",
    "Verify migration preconditions",
    "Apply eligible D1 migrations",
    "Verify migration postconditions",
    "Verify migrated schema fingerprint",
    "Deploy www",
    "Smoke exact www release",
    "Deploy admin",
    "Verify editorial release and owner boundary",
    "Fail on purpose to rehearse the rollback",
    "Restore every Worker this release changed",
  ].map((name) => {
    const index = steps.findIndex((step) => step.name === name);
    assert.ok(index >= 0, `missing step: ${name}`);
    return index;
  });
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  const rehearsal = steps.filter(({ name }) => /rehearse/.test(name ?? ""));
  assert.deepEqual(
    rehearsal.map((step) => step.if),
    ["inputs.rehearse_rollback", "inputs.rehearse_rollback"],
  );
  const restore = steps[order.at(-1)];
  assert.match(restore.if, /^\(failure\(\) \|\| cancelled\(\)\) && /);
  for (const step of steps.slice(0, order.at(-1)))
    assert.doesNotMatch(step.if ?? "", /\b(?:always|failure|cancelled)\(\)/);
  assert.doesNotMatch(text["deploy.yml"], /time-travel\s+restore/);
  assert.match(text["deploy.yml"], /cancel-in-progress: false/);
});

test("no deploy writes a domain, because the automatic release token cannot", () => {
  for (const app of ["www", "admin"]) {
    const config = readFileSync(`apps/${app}/wrangler.toml`, "utf8");
    assert.doesNotMatch(config, /^\s*(?:\[\[?routes|routes?\s*=)/mu, app);
    assert.match(config, /^workers_dev = (?:true|false)$/mu, app);
  }
});

test("a release carries the last one's styles and scripts before it is checked and packed", () => {
  const names = workflows["deploy.yml"].jobs.release.steps.map(
    ({ name }) => name,
  );
  const order = [
    "Build www",
    "Build admin",
    "Keep the last release's styles and scripts",
    "Verify the admin bundle excludes the local owner",
    "Pack verified www build",
    "Pack verified admin build",
  ].map((name) => names.indexOf(name));
  assert.equal(order.includes(-1), false);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
});
