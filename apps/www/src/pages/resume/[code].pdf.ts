import type { APIRoute } from "astro";
import { resumeFileName, resumePdf } from "@anipotts/content/resume/pdf";
import { RESUME_HEADERS, liveResume } from "../../lib/live-resume";

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const resume = await liveResume(params.code, locals);
  if (!resume)
    return new Response("Not found", { status: 404, headers: RESUME_HEADERS });
  return new Response(resumePdf(resume), {
    headers: {
      ...RESUME_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${resumeFileName(resume)}"`,
    },
  });
};
