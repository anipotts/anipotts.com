/// <reference types="astro/client" />

type CfEnv = {
  /** Must be exactly "cms"; anything else fails content routes closed. */
  CONTENT_RUNTIME?: "cms";
  CONTENT_DB?: D1Database;
  CONTENT_MEDIA?: R2Bucket;
  ASSETS: Fetcher;
};

// Worker bindings come from `cloudflare:workers` (see src/lib/runtime-env.ts).
declare namespace Cloudflare {
  interface Env extends CfEnv {}
}
interface Env extends CfEnv {}

declare module "virtual:astro:manifest" {
  export const manifest: { assets: Set<string> };
}
