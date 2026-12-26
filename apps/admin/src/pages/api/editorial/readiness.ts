import type { APIRoute } from "astro";
import { privateJson } from "../../../lib/editorial-security";
import { productionEditor } from "../../../lib/editorial-server";
import { runtimeEnv } from "../../../lib/runtime-env";

/** The editorial middleware requires the exact owner. These probes are SQL
 * reads only, so they answer even when the draft object does not. */
export const GET: APIRoute = async () => {
  const env = runtimeEnv();
  const { CONTENT_DB: published, DRAFTS_DB: drafts } = env as unknown as {
    CONTENT_DB?: D1Database;
    DRAFTS_DB?: D1Database;
  };
  const storageConfigured = Boolean(
    published && drafts && productionEditor(env),
  );
  const probe = async (
    db: D1Database | undefined,
    sql: string,
    requireRow = false,
  ) => {
    if (!db) return "unavailable";
    try {
      const row = await db.prepare(sql).first();
      return !requireRow || row !== null ? "ready" : "unavailable";
    } catch {
      return "unavailable";
    }
  };
  const [publishedState, draftState] = await Promise.all([
    probe(
      published,
      "SELECT version FROM editorial_published_inventory WHERE singleton = 1",
      true,
    ),
    storageConfigured
      ? probe(drafts, "SELECT revision FROM editorial_drafts LIMIT 1")
      : "unavailable",
  ]);
  return privateJson({
    release_sha: import.meta.env.PUBLIC_RELEASE_SHA || "dev",
    schema_version: import.meta.env.PUBLIC_RELEASE_SCHEMA_VERSION || "unknown",
    published: publishedState,
    drafts: draftState,
  });
};
