import { env } from "cloudflare:workers";
import {
  D1_DRAFT_BASE_SCHEMA,
  D1_DRAFT_SCHEMA,
} from "../../src/editorial/d1-drafts";

// Production applies these through migrations/content-publication/0004 and 0005.
await env.CONTENT_DB.batch(
  [...D1_DRAFT_SCHEMA, ...D1_DRAFT_BASE_SCHEMA].map((sql) =>
    env.CONTENT_DB.prepare(sql),
  ),
);
