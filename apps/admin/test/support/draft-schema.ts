import { env } from "cloudflare:workers";
import oldDrafts from "../../migrations/content-publication/0004_private_drafts.sql?raw";
import oldDraftBase from "../../migrations/content-publication/0005_draft_publication_base.sql?raw";
import drafts from "../../migrations/drafts/0001_private_drafts.sql?raw";

/** Each migration keeps one statement per line. */
const apply = (db: D1Database, sql: string) =>
  db.batch(
    sql
      .split("\n")
      .filter((line) => line.trim() && !line.startsWith("--"))
      .map((line) => db.prepare(line)),
  );

// The old tables stay in CONTENT_DB as the source of the one move.
await apply(env.CONTENT_DB, `${oldDrafts}\n${oldDraftBase}`);
await apply(env.DRAFTS_DB, drafts);
