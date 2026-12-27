import assert from "node:assert/strict";
import test from "node:test";
import { privateStoreProblems, trackedFiles } from "./private-stores.mjs";

const files = trackedFiles();
const withText = (path, extra) =>
  files.map((file) =>
    file.path === path ? { ...file, text: `${file.text}\n${extra}` } : file,
  );

test("only Admin names the private draft stores", () => {
  assert.ok(files.some(({ path }) => path === "apps/www/wrangler.toml"));
  assert.deepEqual(privateStoreProblems(files), []);
});

test("the public Worker cannot bind either private store", () => {
  for (const extra of [
    '[[d1_databases]]\nbinding = "X"\ndatabase_name = "anipotts-drafts"',
    '[[d1_databases]]\nbinding = "X"\ndatabase_id = "C494229D-cea0-4bec-b4b4-bd7a147e854f"',
    '[[r2_buckets]]\nbinding = "X"\nbucket_name = "anipotts-drafts-media"',
  ])
    assert.match(
      privateStoreProblems(withText("apps/www/wrangler.toml", extra)).join(),
      /apps\/www\/wrangler\.toml names a private store/,
    );
});

test("a new Worker config cannot bind one either", () => {
  const added = {
    path: "workers/new/wrangler.jsonc",
    text: '{"r2_buckets":[{"bucket_name":"anipotts-drafts-media"}]}',
  };
  assert.equal(privateStoreProblems([...files, added]).length, 1);
});

test("Admin must keep both bindings", () => {
  const without = files.filter(
    ({ path }) => path !== "apps/admin/wrangler.toml",
  );
  assert.match(
    privateStoreProblems(without).join(),
    /no longer binds DRAFTS_DB/,
  );
});
