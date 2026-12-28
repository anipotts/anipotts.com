import { env } from "cloudflare:workers";
import drafts from "../../migrations/drafts/0001_private_drafts.sql?raw";

/** Each migration keeps one statement per line. */
const apply = (db: D1Database, sql: string) =>
  db.batch(
    sql
      .split("\n")
      .filter((line) => line.trim() && !line.startsWith("--"))
      .map((line) => db.prepare(line)),
  );

// CONTENT_DB gets no draft tables, so a read of the old ones fails here.
await apply(env.DRAFTS_DB, drafts);
