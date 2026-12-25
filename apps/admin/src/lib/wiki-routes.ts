import { WIKI_PATH, type KnowledgeRoute } from "./data-routes";
import { WIKI_KINDS, type WikiKind } from "./private-reader-wiki";
import { wikiSlug } from "./wiki-text";

/**
 * Where a `/wiki` URL lands. An article is its slug; every other page has a
 * prefix, which a slug can never have. A search's words stay out of the URL,
 * so a reload never sends them to the server.
 */
export const WIKI_SPECIALS = [
  "all",
  "categories",
  "map",
  "random",
  "recent",
  "search",
  "timeline",
] as const;
export type WikiSpecial = (typeof WIKI_SPECIALS)[number];

export type WikiPlace =
  | { page: "main" }
  | { page: "article"; slug: string }
  | { page: "category"; id: string }
  | { page: "portal"; kind: WikiKind }
  | { page: WikiSpecial }
  /** A record page from the entity directory, or an address with no page. */
  | { page: "record" | "unknown" };

export function wikiPlace({ id, kind }: KnowledgeRoute): WikiPlace {
  if (!id) return kind ? { page: "portal", kind } : { page: "main" };
  if (id.startsWith("ent-")) return { page: "record" };
  const colon = id.indexOf(":");
  if (colon < 0)
    return wikiSlug(id) === id
      ? { page: "article", slug: id }
      : { page: "unknown" };
  const [space, name] = [id.slice(0, colon), id.slice(colon + 1)];
  if (space === "category" && name && wikiSlug(name) === name)
    return { page: "category", id: name };
  if (space === "portal" && Object.hasOwn(WIKI_KINDS, name))
    return { page: "portal", kind: name as WikiKind };
  if (
    space === "special" &&
    (WIKI_SPECIALS as readonly string[]).includes(name)
  )
    return { page: name as WikiSpecial };
  return { page: "unknown" };
}

export const wikiHref = (slug: string) => `${WIKI_PATH}/${slug}`;
export const wikiSpecialHref = (page: WikiSpecial) =>
  `${WIKI_PATH}/special:${page}`;
export const wikiPortalHref = (kind: WikiKind) => `${WIKI_PATH}/portal:${kind}`;
export const wikiCategoryHref = (category: string) =>
  `${WIKI_PATH}/category:${wikiSlug(category)}`;
