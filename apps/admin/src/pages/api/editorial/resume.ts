import type { APIRoute } from "astro";
import { privateJson } from "../../../lib/editorial-security";
import { resumeApi, type ResumeBucket } from "../../../lib/resume-api";
import { runtimeEnv } from "../../../lib/runtime-env";

export const ALL: APIRoute = async ({ request }) => {
  const { CONTENT_MEDIA, DRAFTS_MEDIA, EDITORIAL_PUBLISH_ENABLED } =
    runtimeEnv() as unknown as {
      CONTENT_MEDIA?: ResumeBucket;
      DRAFTS_MEDIA?: ResumeBucket;
      EDITORIAL_PUBLISH_ENABLED?: string;
    };
  if (!CONTENT_MEDIA || !DRAFTS_MEDIA)
    return privateJson({ error: "storage_unavailable" }, 503);
  try {
    return await resumeApi(request, {
      drafts: DRAFTS_MEDIA,
      published: CONTENT_MEDIA,
      publishing: EDITORIAL_PUBLISH_ENABLED === "true",
    });
  } catch {
    return privateJson({ error: "storage_unavailable" }, 503);
  }
};
