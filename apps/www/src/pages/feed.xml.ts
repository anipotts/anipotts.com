import { publicContentContext } from "@anipotts/site/lib/content";
import { inlinePlainText } from "@anipotts/content/public/inline";
import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { siteConfig, resolveSiteSettings } from "@anipotts/content/public/site";
import { publishedSiteSettings } from "@anipotts/site/lib/site-settings";
import { publishedWriting, writingSlug } from "@anipotts/site/lib/content";

export const prerender = false;

export const GET: APIRoute = async (context) => {
  const content = publicContentContext(context.locals);
  const settings = resolveSiteSettings(await publishedSiteSettings(content));
  const writingEntries = (await publishedWriting(content)).slice(0, 50);
  const latestPublication = Math.max(
    0,
    ...writingEntries.map((entry) => entry.data.published_at?.getTime() ?? 0),
  );
  return rss({
    title: siteConfig.displayName,
    description: settings.seo.feedDescription,
    site: context.site ?? siteConfig.url,
    // Pages live at the address without the slash; the other one redirects.
    trailingSlash: false,
    items: writingEntries.map((t) => {
      const link = `/writing/${writingSlug(t)}`;
      return {
        title: t.data.title,
        description: inlinePlainText(t.data.summary),
        link,
        pubDate: t.data.published_at ?? new Date(0),
        // Readers remember a post by its guid. Earlier feeds used the address
        // with a slash, so keeping it stops every old post showing as new.
        customData: `<guid isPermaLink="false">${siteConfig.url}${link}/</guid>`,
      };
    }),
    customData: `<language>en-us</language><lastBuildDate>${new Date(latestPublication).toUTCString()}</lastBuildDate>`,
  });
};
