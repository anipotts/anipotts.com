/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { withRecoveryWriter } from "@anipotts/content/editorial/recovery-fence";

// The control tables from migrations/content-publication/0003_recovery_fence.sql.
beforeEach(async () => {
  await env.CONTENT_DB.batch(
    [
      "DROP TABLE IF EXISTS editorial_recovery_control",
      "DROP TABLE IF EXISTS editorial_recovery_writers",
      "CREATE TABLE editorial_recovery_control (singleton INTEGER PRIMARY KEY, generation INTEGER NOT NULL, phase TEXT NOT NULL, capture_id TEXT)",
      "INSERT INTO editorial_recovery_control VALUES (1,0,'open',NULL)",
      "CREATE TABLE editorial_recovery_writers (token TEXT PRIMARY KEY, generation INTEGER NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL)",
    ].map((sql) => env.CONTENT_DB.prepare(sql)),
  );
});

const pendingWriters = async () =>
  (
    await env.CONTENT_DB.prepare(
      "SELECT count(*) AS n FROM editorial_recovery_writers",
    ).first<{ n: number }>()
  )?.n;

describe("publication write fence", () => {
  it("clears its record after a confirmed write", async () => {
    expect(
      await withRecoveryWriter(env.CONTENT_DB, "synthetic", async () => {
        expect(await pendingWriters()).toBe(1);
        return "written";
      }),
    ).toBe("written");
    expect(await pendingWriters()).toBe(0);
  });

  it("refuses a write before it starts while the database is fenced", async () => {
    await env.CONTENT_DB.prepare(
      "UPDATE editorial_recovery_control SET phase='draining'",
    ).run();
    let started = false;
    await expect(
      withRecoveryWriter(env.CONTENT_DB, "synthetic", async () => {
        started = true;
      }),
    ).rejects.toThrow("recovery_write_fenced");
    expect(started).toBe(false);
  });

  it("keeps the record when a write's outcome is unknown", async () => {
    await expect(
      withRecoveryWriter(env.CONTENT_DB, "synthetic", async () => {
        throw new Error("synthetic_lost_response");
      }),
    ).rejects.toThrow("synthetic_lost_response");
    expect(await pendingWriters()).toBe(1);
  });
});
