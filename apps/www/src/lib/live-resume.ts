import { RESUME_LIVE_KEY, readLiveResume } from "@anipotts/content/resume/link";
import { parseResume, type Resume } from "@anipotts/content/resume/text";
import { runtimeEnv } from "@anipotts/site/lib/runtime-env";

/** On every answer under /resume, so nothing along the way keeps or lists it.
 * robots.txt does not mention the page: naming it there would announce it. */
export const RESUME_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

/** The resume behind a link, or null for a link that is wrong, replaced or
 * turned off. Those look alike, like any address that was never here. */
export async function liveResume(
  code: string | undefined,
  locals: object,
): Promise<Resume | null> {
  const bucket = runtimeEnv(locals).CONTENT_MEDIA;
  if (!bucket || !code) return null;
  const object = await bucket.get(RESUME_LIVE_KEY);
  const live = object && readLiveResume(await object.json().catch(() => null));
  return live && live.code === code ? parseResume(live.text) : null;
}
