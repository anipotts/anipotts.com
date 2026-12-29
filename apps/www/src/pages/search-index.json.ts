import { inlinePlainText } from "@anipotts/content/public/inline";
import {
  publicContentContext,
  publishedWriting,
  writingSlug,
} from "@anipotts/site/lib/content";

export const prerender = false;

/** Final public serving artifact. Only explicitly published writing enters this file. */
export async function GET({ locals }: import("astro").APIContext) {
  const writing = await publishedWriting(publicContentContext(locals));
  const items = writing.map((entry) => {
    const { title, published_at } = entry.data;
    const summary = inlinePlainText(entry.data.summary);
    return {
      slug: writingSlug(entry),
      title,
      summary,
      date: published_at?.toISOString() ?? null,
      text: [title, summary, entry.body].join(" ").toLowerCase(),
    };
  });
  return Response.json(items);
}
