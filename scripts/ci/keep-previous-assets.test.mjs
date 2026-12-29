import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { keepPreviousAssets, releaseBuild } from "./keep-previous-assets.mjs";

const DAY = 24 * 60 * 60 * 1000;

async function folders(t, count) {
  const root = await mkdtemp(join(tmpdir(), "assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = Array.from({ length: count }, (_, i) => join(root, `${i}`));
  for (const path of paths) await mkdir(path);
  return paths;
}

test("a page from the last release still finds its files", async (t) => {
  const [previous, current] = await folders(t, 2);
  await writeFile(join(previous, "Shell.CWnP7Bwu.css"), "old");
  await writeFile(join(previous, "theme.DicHCsCb.js"), "old copy");
  await writeFile(join(current, "theme.DicHCsCb.js"), "new copy");
  await writeFile(join(current, "Shell.D4UaK8by.css"), "new");
  assert.deepEqual(await keepPreviousAssets(previous, current), [
    "Shell.CWnP7Bwu.css",
  ]);
  assert.equal(
    await readFile(join(current, "Shell.CWnP7Bwu.css"), "utf8"),
    "old",
  );
  assert.equal(
    await readFile(join(current, "theme.DicHCsCb.js"), "utf8"),
    "new copy",
    "this release's own file wins",
  );
});

test("only regular hashed files are carried", async (t) => {
  const [previous, current] = await folders(t, 2);
  for (const name of ["index.html", "app.js", "app.Ab12Cd34.js.map"])
    await writeFile(join(previous, name), "x");
  await mkdir(join(previous, "dir.Ab12Cd34.js"));
  await symlink("/etc/hostname", join(previous, "link.Ab12Cd34.js"));
  await writeFile(join(previous, "ap-phone-56.-5-LStm9.webp"), "x");
  assert.deepEqual(await keepPreviousAssets(previous, current), [
    "ap-phone-56.-5-LStm9.webp",
  ]);
});

test("a file lasts seven days after the last release that built it", async (t) => {
  const [first, second, third, fourth] = await folders(t, 4);
  const start = Date.UTC(2026, 0, 1);
  const name = "Shell.CWnP7Bwu.css";
  await writeFile(join(first, name), "old");
  // A build restored from a cache can carry any time; the release sets it.
  await utimes(join(first, name), 0, 0);
  await keepPreviousAssets(second, first, start);
  assert.deepEqual(await keepPreviousAssets(first, second, start + 3 * DAY), [
    name,
  ]);
  assert.equal((await stat(join(second, name))).mtimeMs, start);
  assert.deepEqual(await keepPreviousAssets(second, third, start + 6 * DAY), [
    name,
  ]);
  assert.deepEqual(
    await keepPreviousAssets(third, fourth, start + 8 * DAY),
    [],
  );
  assert.deepEqual(await readdir(fourth), []);
});

test("the newest build of the last release is used", () => {
  const build = (id, name, expired = false) => ({ id, name, expired });
  assert.equal(
    releaseBuild([
      build(1, "release-1"),
      build(3, "other"),
      build(2, "release-2"),
      build(4, "release-3", true),
    ]).id,
    2,
  );
  assert.equal(releaseBuild([]), undefined);
});
