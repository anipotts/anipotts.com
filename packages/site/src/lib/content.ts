import { recordAtAddress } from "@anipotts/content/public/addresses";
import { isPublicProject, isPublishedWriting } from "@anipotts/content/public";
import {
  projectSchema,
  writingSchema,
  type ProjectFrontmatter,
  type WritingFrontmatter,
} from "@anipotts/content/public/schema";
import {
  homepageSchema,
  listingPageSchema,
  workPageSchema,
  systemsPageSchema,
} from "@anipotts/content/public/pages";
import {
  publicationData,
  publicationFor,
  publicationHtml,
  type PublicContentContext,
} from "./published-runtime";
import { byRankThenSlug } from "./listing-order";
import type { PublishedSnapshot } from "@anipotts/content/editorial/direct-publication";
import type { EntryCard } from "./social-card/routes";
export { publicContentContext } from "./published-runtime";

/** Shared by published pages and admin previews. */
type Entry<Collection extends string, Data> = {
  id: string;
  collection: Collection;
  body: string;
  data: Data;
  rendered?: { html: string };
};
export type Project = Entry<"projects", ProjectFrontmatter>;
export type Writing = Entry<"writing", WritingFrontmatter>;
export const writingSlug = (t: Writing): string => t.data.slug ?? t.id;
export const projectSlug = (p: Project): string => p.data.slug ?? p.id;
/** Work pages renamed before a record kept its own old addresses, by record
 * id. They follow the record, so they can never point back at each other. */
const RENAMED_WORK: Readonly<Record<string, readonly string[]>> = {
  agents: ["claude-code-tips"],
};
/** Where an entry is and where it used to be. */
export const address = <T extends Writing | Project>(entry: T) => ({
  slug: entry.data.slug ?? entry.id,
  former_slugs: [
    ...(entry.data.former_slugs ?? []),
    ...((entry.collection === "projects" && RENAMED_WORK[entry.id]) || []),
  ],
  entry,
});
/** A link as the site answers it today. One to an article or project follows it
 * to its current address, and is gone while that is not published. */
export function siteLinkToday(
  href: string,
  allWork: Project[],
  allWriting: Writing[],
): string | undefined {
  const link = /^\/(work|writing)\/([^/?#]+)\/?([?#].*)?$/u.exec(href);
  if (!link) return href || undefined;
  const [, section, slug = "", rest = ""] = link;
  const records = (section === "work" ? allWork : allWriting).map(address);
  const record =
    recordAtAddress(records, slug) ??
    records.find(({ entry }) => entry.id === slug);
  return record && `/${section}/${record.slug}${rest}`;
}
/** Treatment written for a project here follows it to a new address. */
const isProject = (p: Project, slug: string): boolean =>
  projectSlug(p) === slug || Boolean(p.data.former_slugs?.includes(slug));
/** The title a project's own page and share image show. */
export const projectTitle = (p: Project): string =>
  isProject(p, "agents")
    ? p.data.card_title?.trim() || p.data.title
    : p.data.title;
/** Logos the page paints as one dark shape on their white tile. */
export const projectLogoIsAdaptive = (p: Project): boolean =>
  p.data.identity.logo_tone === "adaptive" ||
  isProject(p, "pgi-research-platform");

export const writingCard = (t: Writing): EntryCard => ({
  kind: "writing",
  slug: writingSlug(t),
  title: t.data.title,
});
export const projectCard = (p: Project): EntryCard => ({
  kind: "work",
  slug: projectSlug(p),
  title: projectTitle(p),
  logo: {
    src: p.data.identity.logo_src,
    dark: p.data.identity.logo_tone === "light" || projectLogoIsAdaptive(p),
  },
});

/** All public listings reject duplicate visible slugs before sorting. */
async function publishedEntries<C extends string, D extends { slug?: string }>(
  context: PublicContentContext,
  kind: "writing" | "work",
  collection: C,
  schema: { parse(input: unknown): D },
  visible: (data: D) => boolean,
) {
  const entries = [];
  const seen = new Set<string>();
  for (const publication of (await context.inventory).publications) {
    if (publication.record.kind !== kind) continue;
    const parsed = publicationData(context, publication);
    const data = schema.parse(parsed.data);
    if (!visible(data)) continue;
    const id = publication.record.id;
    const slug = data.slug ?? id;
    if (seen.has(slug)) throw new Error("public_route_collision");
    seen.add(slug);
    entries.push({
      id,
      collection,
      body: parsed.body.trim(),
      data,
      publication,
    });
  }
  return entries;
}

export async function publishedWriting(context: PublicContentContext) {
  const entries = await publishedEntries(
    context,
    "writing",
    "writing",
    writingSchema,
    isPublishedWriting,
  );
  return entries.sort(
    byRankThenSlug((entry) => entry.data.published_at?.getTime(), writingSlug),
  );
}

export async function visibleProjects(context: PublicContentContext) {
  const entries = await publishedEntries(
    context,
    "work",
    "projects",
    projectSchema,
    isPublicProject,
  );
  return entries.sort(
    byRankThenSlug((entry) => entry.data.sort_order, projectSlug),
  );
}

/** Only detail routes compile Markdown. */
export async function renderPublishedEntry<
  T extends { publication: PublishedSnapshot },
>(entry: T, context: PublicContentContext) {
  const html = await publicationHtml(context, entry.publication);
  return { ...entry, rendered: { html } };
}

const pageSchemas = {
  home: homepageSchema,
  work: workPageSchema,
  writing: listingPageSchema,
  systems: systemsPageSchema,
} as const;

export async function publicPage<K extends keyof typeof pageSchemas>(
  id: K,
  context: PublicContentContext,
) {
  const page = await publicationFor(context, { kind: "page", id });
  const data = page && publicationData(context, page).data;
  if (!data) throw new Error("public_page_unavailable");
  return pageSchemas[id].parse(data) as ReturnType<
    (typeof pageSchemas)[K]["parse"]
  >;
}

export function formatDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
