import assert from "node:assert/strict";
import test from "node:test";
import {
  lastShippedSha,
  liveRun,
  releaseBaseline,
} from "./release-baseline.mjs";

const sha = (letter) => letter.repeat(40);
const run = (number, letter, overrides = {}) => ({
  run_number: number,
  head_sha: sha(letter),
  head_branch: "main",
  event: "push",
  status: "completed",
  conclusion: "success",
  ...overrides,
});

test("the newest finished push release is the baseline, in any list order", () => {
  assert.equal(
    lastShippedSha([run(1, "a"), run(3, "c"), run(2, "b")]),
    sha("c"),
  );
});

test("releases that did not ship leave their changes for the next one", () => {
  for (const overrides of [
    { conclusion: "cancelled" },
    { conclusion: "failure" },
    { status: "in_progress", conclusion: null },
    { status: "waiting", conclusion: null },
    { event: "workflow_dispatch" },
    { head_branch: "other" },
  ])
    assert.equal(
      lastShippedSha([run(1, "a"), run(2, "b", overrides)]),
      sha("a"),
      JSON.stringify(overrides),
    );
});

test("a missing history stops the release", () => {
  assert.throws(() => lastShippedSha([]), /no finished push release/);
  assert.throws(() => lastShippedSha(undefined), /no finished push release/);
});

test("an older commit cannot replace a newer shipped release", () => {
  const runs = [run(1, "a"), run(2, "b")];
  assert.equal(
    releaseBaseline(runs, sha("c"), () => true),
    sha("b"),
  );
  assert.throws(
    () => releaseBaseline(runs, sha("a"), () => false),
    /already shipped/,
  );
});

test("a finished manual release is live, though it is not the baseline", () => {
  const runs = [
    run(1, "a"),
    run(2, "b", { event: "workflow_dispatch" }),
    run(3, "c", { conclusion: "failure" }),
  ];
  assert.equal(liveRun(runs).head_sha, sha("b"));
  assert.equal(lastShippedSha(runs), sha("a"));
  assert.throws(() => liveRun([]), /no finished release/);
});
