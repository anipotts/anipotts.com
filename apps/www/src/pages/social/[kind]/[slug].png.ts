import type { APIRoute } from "astro";
import { siteConfig } from "@anipotts/content/public";
import { recordAtAddress } from "@anipotts/content/public/addresses";
import {
  address,
  projectCard,
  publicContentContext,
  publishedWriting,
  visibleProjects,
  writingCard,
} from "@anipotts/site/lib/content";
import { runtimeEnv } from "@anipotts/site/lib/runtime-env";
import { cardPainter } from "../../../lib/social-card/painter";
import { readCardLogo } from "../../../lib/social-card/logo";

export const prerender = false;

/** The image a post or project shows when its link is shared. Only what is
 * published has one, and a link shared at an old address keeps it. The content middleware gives it the page's validator and
 * edge copy, so a publish repaints it and nothing else does. */
export const GET: APIRoute = async ({ params, locals, url }) => {
  const context = publicContentContext(locals);
  const { kind, slug } = params;
  let card;
  if (kind === "work") {
    const projects = (await visibleProjects(context)).map(address);
    const project = recordAtAddress(projects, slug ?? "")?.entry;
    card = project && projectCard(project);
  } else if (kind === "writing") {
    const posts = (await publishedWriting(context)).map(address);
    const post = recordAtAddress(posts, slug ?? "")?.entry;
    card = post && writingCard(post);
  }
  if (!card) return new Response("Not found", { status: 404 });
  const logo = card.logo
    ? await readCardLogo(card.logo, runtimeEnv(locals), url)
    : null;
  const painter = cardPainter();
  const png =
    painter.entry({
      title: card.title,
      seed: `${card.kind}/${card.slug}`,
      logo,
    }) ?? painter.site({ name: siteConfig.displayName });
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
