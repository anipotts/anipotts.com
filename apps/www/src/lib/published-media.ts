import {
  publicMarkdownHtml,
  type PublicContentContext,
} from "@anipotts/site/lib/published-runtime";
import {
  publishedWriting,
  visibleProjects,
  publicPage,
} from "@anipotts/site/lib/content";
export const publicMediaId = /^[a-f0-9]{64}\.(?:jpg|png|webp|gif)$/u;

/** Inspect only visible records and rendered Markdown links. */
export async function hasPublicMediaReference(
  context: PublicContentContext,
  id: string,
): Promise<boolean> {
  if (!publicMediaId.test(id)) return false;
  const path = `/images/editorial/${id}`;
  const structuredReference = (value: unknown): boolean => {
    if (typeof value === "string") return value === path;
    if (Array.isArray(value)) return value.some(structuredReference);
    return Boolean(
      value &&
      typeof value === "object" &&
      Object.values(value).some(structuredReference),
    );
  };
  for (const entry of [
    ...(await publishedWriting(context)),
    ...(await visibleProjects(context)),
  ]) {
    const html = await publicMarkdownHtml(entry.body);
    if (
      structuredReference(entry.data) ||
      [...html.matchAll(/\b(?:src|href)="([^"]+)"/gu)].some(
        (match) => match[1] === path,
      )
    )
      return true;
  }
  for (const page of ["home", "work", "writing", "systems"] as const) {
    if (structuredReference(await publicPage(page, context))) return true;
  }
  return false;
}
