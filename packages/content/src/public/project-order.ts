import { currentAddresses } from "./addresses.js";
import type { ProjectFrontmatter } from "./schema.js";

/** What places a project on the homepage and the Work page. */
export type ProjectPlace = Pick<
  ProjectFrontmatter,
  | "kind"
  | "public_state"
  | "homepage_placement"
  | "homepage_order"
  | "sort_order"
  | "former_slugs"
> & { slug: string };

const byRank =
  (rank: "homepage_order" | "sort_order") =>
  (a: ProjectPlace, b: ProjectPlace) =>
    b[rank] - a[rank] || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

/** Named entries that exist, in the order the page names them. */
function named<T extends ProjectPlace>(
  projects: readonly T[],
  slugs: readonly string[],
): T[] {
  const bySlug = new Map(projects.map((project) => [project.slug, project]));
  return currentAddresses(projects, slugs).flatMap(
    (slug) => bySlug.get(slug) ?? [],
  );
}

/**
 * The projects one part of the homepage shows. The homepage names them; until
 * it does, each project's own placement and order decide.
 */
export function homepageProjects<T extends ProjectPlace>(
  projects: readonly T[],
  place: "experience" | "work",
  section: { project_slugs?: readonly string[]; limit?: number },
): T[] {
  if (section.project_slugs) return named(projects, section.project_slugs);
  const placed = projects
    .filter((project) => project.homepage_placement === place)
    .sort(byRank("homepage_order"));
  return place === "work" ? placed.slice(0, section.limit ?? 4) : placed;
}

export type WorkBucketId = "experience" | "selected" | "archive";

/**
 * One group of the Work page. A project's kind and visibility decide the
 * group; the page decides the order. Projects it has not placed yet come
 * after the ones it has.
 */
export function workBucketProjects<T extends ProjectPlace>(
  projects: readonly T[],
  id: WorkBucketId,
  slugs: readonly string[] = [],
): T[] {
  const group = projects
    .filter((project) =>
      id === "experience"
        ? project.kind === "experience"
        : project.kind === "project" &&
          project.public_state === (id === "selected" ? "featured" : "listed"),
    )
    .sort(byRank("sort_order"));
  const first = named(group, slugs);
  return [...first, ...group.filter((project) => !first.includes(project))];
}
