import assert from "node:assert/strict";
import test from "node:test";
import {
  captureProduction,
  restoreProduction,
} from "./production-rollback.mjs";

const release = { sha: "a".repeat(40), schema: "0044" };

/** Three live Workers. `live` maps a config directory to its version. */
function fakeProvider(live, overrides = {}) {
  const calls = [];
  const name = (config) => config.split("/")[1];
  return {
    calls,
    live,
    active: async (config) => live[name(config)],
    rollback: async (config, version) => {
      calls.push(`rollback ${name(config)} ${version}`);
      live[name(config)] = version;
    },
    release: async () => release,
    smoke: async ({ target, expectedSha, expectedSchema, allowUnversioned }) =>
      calls.push(
        `smoke ${target} ${allowUnversioned ? "unversioned" : `${expectedSha[0]} ${expectedSchema}`}`,
      ),
    boundary: async () => calls.push("boundary admin"),
    sleep: async () => {},
    ...overrides,
  };
}
const before = () => ({ newsletter: "n1", www: "w1", admin: "a1" });
const all = ["www", "admin", "newsletter"];
const shipped = { newsletter: "success", www: "success", admin: "success" };

async function released(options = {}) {
  const io = fakeProvider(before(), options.overrides);
  const captured = await captureProduction(options.targets ?? all, {
    editorial: options.editorial ?? true,
    io,
  });
  Object.assign(io.live, { newsletter: "n2", www: "w2", admin: "a2" });
  return { io, captured };
}

test("a failed admin check restores every Worker, last deployed first", async () => {
  const { io, captured } = await released();
  const results = await restoreProduction(captured, shipped, {
    editorial: true,
    io,
  });
  assert.deepEqual(io.calls, [
    "rollback admin a1",
    "boundary admin",
    "rollback www w1",
    "smoke www a 0044",
    "rollback newsletter n1",
  ]);
  assert.deepEqual(
    results.map(({ target, state }) => [target, state]),
    [
      ["admin", "restored"],
      ["www", "restored"],
      ["newsletter", "restored"],
    ],
  );
  assert.deepEqual(io.live, before());
});

test("a failed www check leaves the admin that never deployed alone", async () => {
  const { io, captured } = await released();
  io.live.admin = "a1";
  await restoreProduction(
    captured,
    { newsletter: "skipped", www: "success", admin: "skipped" },
    { editorial: true, io },
  );
  assert.deepEqual(io.calls, ["rollback www w1", "smoke www a 0044"]);
});

test("a Worker outside the release is never touched", async () => {
  const { io, captured } = await released({ targets: ["www"] });
  assert.deepEqual(
    captured.map(({ target }) => target),
    ["www"],
  );
  await restoreProduction(captured, shipped, { editorial: true, io });
  assert.deepEqual(io.calls, ["rollback www w1", "smoke www a 0044"]);
});

test("a failed deploy is restored only if its upload went live", async () => {
  const { io, captured } = await released();
  const outcomes = { www: "failure", admin: "skipped" };
  let reads = 0;
  // The provider still reports the old version on the first read.
  io.active = async () => (++reads === 1 ? "w1" : "w2");
  const late = await restoreProduction(captured, outcomes, {
    editorial: true,
    io,
  });
  assert.equal(late[0].state, "restored");

  io.calls.length = 0;
  io.active = async () => "w1";
  const unchanged = await restoreProduction(captured, outcomes, {
    editorial: true,
    io,
  });
  assert.equal(unchanged[0].state, "unchanged");
  assert.deepEqual(io.calls, []);
});

test("a stale status read cannot skip a Worker that deployed", async () => {
  const { io, captured } = await released();
  io.active = async () => "w1";
  await restoreProduction(
    captured,
    { www: "success" },
    { editorial: true, io },
  );
  assert.equal(io.calls[0], "rollback www w1");
});

test("one failed restore is reported and the others still run", async () => {
  const { io, captured } = await released();
  const rollback = io.rollback;
  io.rollback = async (config, version) => {
    if (config.includes("admin")) throw new Error("wrangler rollback failed");
    return rollback(config, version);
  };
  const results = await restoreProduction(captured, shipped, {
    editorial: true,
    io,
  });
  assert.deepEqual(
    results.map(({ state }) => state),
    ["failed", "restored", "restored"],
  );
});

test("a restore that fails its live check is not reported as restored", async () => {
  const { io, captured } = await released();
  io.smoke = async () => {
    throw new Error("release SHA mismatch");
  };
  const [result] = await restoreProduction(
    captured,
    { www: "success" },
    { editorial: true, io },
  );
  assert.equal(result.state, "failed");
});

test("admin health is used only when an identity can read it", async () => {
  const { io, captured } = await released({ editorial: false });
  await restoreProduction(
    captured,
    { admin: "success" },
    { editorial: false, io },
  );
  assert.deepEqual(io.calls, ["rollback admin a1", "smoke admin a 0044"]);
  const editorial = await released();
  assert.equal(
    editorial.captured.find(({ target }) => target === "admin").release,
    undefined,
  );
});

test("a previous release without an identity restores unversioned", async () => {
  const { io, captured } = await released({
    overrides: { release: async () => ({ sha: "unknown", schema: "unknown" }) },
  });
  await restoreProduction(
    captured,
    { www: "success" },
    { editorial: true, io },
  );
  assert.equal(io.calls[1], "smoke www unversioned");
});
