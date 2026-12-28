import { recordAtAddress } from "@anipotts/content/public/addresses";
import { isPublicProject, isPublishedWriting } from "@anipotts/content/public";
import { projectSchema, writingSchema } from "@anipotts/content/public/schema";
import {
  homepageSchema,
  listingPageSchema,
  workPageSchema,
  systemsPageSchema,
} from "@anipotts/content/public/pages";
import {
  publicationData,
  publicationHtml,
  type PublicContentContext,
} from "./published-runtime";
import { byNewestThenSlug, byRankThenSlug } from "./listing-order";
import type { PublishedSnapshot } from "@anipotts/content/editorial/direct-publication";
import type { EntryCard } from "./social-card/routes";
export { publicContentContext } from "./published-runtime";

/** A published record in the entry shape Astro's `render` reads. */
type Entry<Collection extends string, Schema extends { _output: unknown }> = {
  id: string;
  collection: Collection;
  body: string;
  data: Schema["_output"];
  rendered?: { html: string };
  publication?: PublishedSnapshot;
};
export type Project = Entry<"projects", typeof projectSchema>;
export type Writing = Entry<"writing", typeof writingSchema>;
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

function uniqueRoutes<T>(entries: T[], slug: (entry: T) => string): T[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    const route = slug(entry);
    if (seen.has(route)) throw new Error("public_route_collision");
    seen.add(route);
  }
  return entries;
}
export async function publishedWriting(
  context: PublicContentContext,
): Promise<Writing[]> {
  const overrides: Writing[] = [];
  for (const item of (await context.inventory).publications) {
    if (item.record.kind !== "writing") continue;
    const parsed = publicationData(context, item);
    overrides.push({
      id: item.record.id,
      collection: "writing",
      // Astro's glob loader trims entry bodies; match it for Git parity.
      body: parsed.body.trim(),
      data: writingSchema.parse(parsed.data),
      publication: item,
    });
  }
  return uniqueRoutes(
    overrides.filter((entry) => isPublishedWriting(entry.data)),
    writingSlug,
  ).sort(
    byNewestThenSlug(
      (entry) => entry.data.published_at?.getTime(),
      writingSlug,
    ),
  );
}
export async function visibleProjects(
  context: PublicContentContext,
): Promise<Project[]> {
  const overrides: Project[] = [];
  for (const item of (await context.inventory).publications) {
    if (item.record.kind !== "work") continue;
    const parsed = publicationData(context, item);
    overrides.push({
      id: item.record.id,
      collection: "projects",
      // Astro's glob loader trims entry bodies; match it for Git parity.
      body: parsed.body.trim(),
      data: projectSchema.parse(parsed.data),
      publication: item,
    });
  }
  return uniqueRoutes(
    overrides.filter((entry) => isPublicProject(entry.data)),
    projectSlug,
  ).sort(byRankThenSlug((entry) => entry.data.sort_order, projectSlug));
}
/** Only detail routes compile Markdown; lists and discovery use metadata/body. */
export async function renderPublishedEntry<T extends Writing | Project>(
  entry: T,
  context: PublicContentContext,
): Promise<T> {
  return entry.publication
    ? {
        ...entry,
        rendered: { html: await publicationHtml(context, entry.publication) },
      }
    : entry;
}
const pageDefinitions = {
  home: { collection: "home", schema: homepageSchema },
  work: { collection: "workPage", schema: workPageSchema },
  writing: { collection: "writingPage", schema: listingPageSchema },
  systems: { collection: "systemsPage", schema: systemsPageSchema },
} as const;
export async function publicPage<K extends keyof typeof pageDefinitions>(
  id: K,
  context: PublicContentContext,
) {
  const definition = pageDefinitions[id];
  const override = (await context.inventory).publications.find(
    (item) => item.record.kind === "page" && item.record.id === id,
  );
  const data = override ? publicationData(context, override).data : undefined;
  if (!data) throw new Error("public_page_unavailable");
  return definition.schema.parse(data) as ReturnType<
    (typeof pageDefinitions)[K]["schema"]["parse"]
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
