/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { deleteOldObjectCopy } from "../../src/editorial/old-object-copy";

const id = `${"a".repeat(64)}.gif`;
const seed = async (storage: DurableObjectStorage) => {
  storage.sql.exec(`
    CREATE TABLE drafts (key TEXT PRIMARY KEY);
    CREATE TABLE revisions (key TEXT PRIMARY KEY);
    CREATE TRIGGER editorial_revisions_retained BEFORE DELETE ON revisions
      BEGIN SELECT RAISE(IGNORE); END;
    CREATE TABLE save_requests (id TEXT PRIMARY KEY);
    CREATE TABLE publications (id TEXT PRIMARY KEY);
    INSERT INTO drafts VALUES ('one');
    INSERT INTO revisions VALUES ('one');
    INSERT INTO publications VALUES ('one');
  `);
  await storage.put(`media:${id}`, { id });
  await storage.put(
    Object.fromEntries(
      Array.from({ length: 127 }, (_, part) => [
        `media:${id}:${part}`,
        new Uint8Array([part]),
      ]),
    ),
  );
  await storage.put(`media:${id}:127`, new Uint8Array([127]));
  await storage.put("other", "kept");
};
const names = (storage: DurableObjectStorage) =>
  storage.sql
    .exec<{ name: string }>("SELECT name FROM sqlite_master")
    .toArray()
    .map((row) => row.name);

it("deletes only the old draft tables and images", async () => {
  await env.DRAFTS_MEDIA.put(`editorial-private/${id}`, "copied");
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  await runInDurableObject(instance, async (_, { storage }) => {
    await seed(storage);
    expect(await deleteOldObjectCopy(storage, env.DRAFTS_MEDIA)).toBe(
      "deleted",
    );
    const left = names(storage);
    for (const old of ["drafts", "revisions", "save_requests"])
      expect(left).not.toContain(old);
    expect(left).not.toContain("editorial_revisions_retained");
    expect(left).toContain("publications");
    expect(left).toContain("editorial_recovery_control");
    expect([...(await storage.list()).keys()]).toEqual(["other"]);
    expect(await deleteOldObjectCopy(storage, env.DRAFTS_MEDIA)).toBe("absent");
  });
  await env.DRAFTS_MEDIA.delete(`editorial-private/${id}`);
});

it("keeps everything when an image was never copied", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  await runInDurableObject(instance, async (_, { storage }) => {
    await seed(storage);
    expect(await deleteOldObjectCopy(storage, env.DRAFTS_MEDIA)).toBe("kept");
    expect(names(storage)).toContain("drafts");
    expect((await storage.list({ prefix: "media:" })).size).toBe(129);
  });
});
