import { env } from "cloudflare:workers";
import { D1_DRAFT_SCHEMA } from "../../src/editorial/d1-drafts";

// Production applies this through migrations/content-publication/0004.
await env.CONTENT_DB.batch(
  D1_DRAFT_SCHEMA.map((sql) => env.CONTENT_DB.prepare(sql)),
);
