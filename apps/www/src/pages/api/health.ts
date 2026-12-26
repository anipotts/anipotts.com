import type { APIRoute } from "astro";
import { publicContentContext } from "@anipotts/site/lib/published-runtime";

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
  let tablesOk = false;
  try {
    // The published store is the only database this app reads.
    tablesOk = Number.isSafeInteger(await publicContentContext(locals).version);
  } catch {
    // Report only availability, never database errors.
  }
  return Response.json(
    {
      app: "www",
      ok: tablesOk,
      d1: tablesOk ? "connected" : "error",
      tables_ok: tablesOk,
      release_sha: import.meta.env.PUBLIC_RELEASE_SHA || "dev",
      schema_version:
        import.meta.env.PUBLIC_RELEASE_SCHEMA_VERSION || "unknown",
      ts: new Date().toISOString(),
    },
    { status: tablesOk ? 200 : 503 },
  );
};
