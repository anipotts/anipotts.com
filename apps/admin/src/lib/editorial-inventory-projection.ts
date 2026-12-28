import { projectRecordIdentity } from "./project-identity";
import { libraryPath } from "./content-library-state";
import { editorialRecordSummary } from "./editorial-record-summary";
import {
  editorialRecordPath,
  editorialRecordSchema,
  parseEditorialSource,
  validateEditorialSource,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import {
  inventoryDraftMetadata,
  type InventoryDraftMetadata,
} from "../editorial/draft-inventory-metadata";
import type { Draft } from "../editorial/draft-store";
import { type ProjectPlace } from "@anipotts/content/public/project-order";
import type { CatalogRecord } from "../components/astryx/EditorialApp";

export {
  inventoryDraftMetadata,
  type InventoryDraftMetadata,
} from "../editorial/draft-inventory-metadata";

export type InventoryEntry = {
  collection: string;
  id: string;
  data: Record<string, unknown>;
  body?: string;
  /** When the content store last published this record. */
  publishedAt?: string;
  /** The content store's id for that publication. */
  publicationId?: string;
};
export type ProjectedRecord = CatalogRecord & {
  collection: string;
  id: string;
  changesPending: boolean;
  changedFields?: string[];
  privateRevision?: number;
  privateUpdatedAt?: string;
  publishedUpdated?: CatalogRecord["updated"];
  intendedVisibility?: string;
  capabilities: {
    editable: boolean;
    previewable: boolean;
    reviewOnly: boolean;
  };
};
export type EditorialInventoryStatus = {
  published: "ready" | "unavailable";
  drafts: "ready" | "partial" | "unavailable";
};

const sections: Record<string, string> = {
  home: "home",
  projects: "work",
  workPage: "work",
  writing: "writing",
  writingPage: "writing",
  systemsPage: "systems",
};
export function inventoryIdentity(
  entry: Pick<InventoryEntry, "collection" | "id">,
): EditorialRecord | null {
  const parsed = editorialRecordSchema.safeParse({
    kind:
      entry.collection === "projects"
        ? "work"
        : entry.collection === "writing"
          ? "writing"
          : "page",
    id: entry.id,
  });
  return parsed.success ? parsed.data : null;
}
function timestamp(value: number): string | undefined {
  return Number.isFinite(value) && !Number.isNaN(new Date(value).getTime())
    ? new Date(value).toISOString()
    : undefined;
}
/** The status of a record in the bin: hidden everywhere until asked for. */
const DELETED = "deleted";
export const isDeleted = (record: { status: string }) =>
  record.status === DELETED;
/** A record's public state that keeps it on the site. */
const LIVE_STATES = new Set(["published", "featured", "listed"]);

const formerSlugs = ({ data }: InventoryEntry): string[] | undefined =>
  Array.isArray(data.former_slugs) ? data.former_slugs : undefined;

/** Where a published project sits, for the pages that list projects. */
function projectPlace(entry: InventoryEntry): ProjectPlace {
  const data = entry.data as Partial<ProjectPlace>;
  const order = (value: unknown) => (typeof value === "number" ? value : 0);
  // An old name for the homepage's Work section.
  const placement = data.homepage_placement as string | undefined;
  return {
    slug: text(entry.data.slug) ?? entry.id,
    former_slugs: formerSlugs(entry),
    kind: data.kind ?? "project",
    public_state: data.public_state ?? "hidden",
    homepage_placement:
      placement === "making" ? "work" : (data.homepage_placement ?? "none"),
    homepage_order: order(data.homepage_order),
    sort_order: order(data.sort_order),
  };
}

/** When the content store last published or hid a record. */
function latestPublishedUpdate(
  publication: Pick<InventoryEntry, "publishedAt" | "publicationId">,
  status: string,
): CatalogRecord["updated"] {
  if (!publication.publicationId) return undefined;
  const cms = Date.parse(publication.publishedAt ?? "");
  if (!Number.isFinite(cms)) return undefined;
  return {
    at: new Date(cms).toISOString(),
    source: LIVE_STATES.has(status) ? "cms" : "hidden",
  };
}
function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, comparable(item)]),
    );
  return value;
}
function sameValue(before: unknown, after: unknown) {
  return (
    JSON.stringify(comparable(before)) === JSON.stringify(comparable(after))
  );
}
function comparableBody(body: string) {
  // Ignore transport line endings and boundary blank lines, not Markdown indentation or formatting.
  return body.replace(/\r\n/gu, "\n").replace(/^\n+|\n+$/gu, "");
}
/** Labels describe evidenced changes, not validation/readiness or full source disclosure. */
export function inventoryChangedFields(
  entry: InventoryEntry,
  source: string,
): string[] | undefined {
  const identity = inventoryIdentity(entry);
  if (!identity) return undefined;
  try {
    const parsed = parseEditorialSource(source);
    const validated = validateEditorialSource(identity, source);
    if (!validated.success) return undefined;
    const next = validated.data as Record<string, unknown>;
    const previous = entry.data;
    const labels = new Set<string>();
    const names: Record<string, string> = {
      title: "Title",
      headline: "Title",
      hero_title: "Title",
      summary: "Subtitle",
      subtitle: "Subtitle",
      deck: "Subtitle",
      hero_summary: "Subtitle",
      tags: "Tags",
      public_state: "Visibility",
    };
    const compareFields = (
      before: unknown,
      after: unknown,
      path: string[] = [],
    ) => {
      if (sameValue(before, after)) return;
      if (
        before &&
        after &&
        typeof before === "object" &&
        typeof after === "object" &&
        !Array.isArray(before) &&
        !Array.isArray(after) &&
        !(before instanceof Date) &&
        !(after instanceof Date)
      ) {
        const left = before as Record<string, unknown>;
        const right = after as Record<string, unknown>;
        for (const key of new Set([
          ...Object.keys(left),
          ...Object.keys(right),
        ]))
          compareFields(left[key], right[key], [...path, key]);
        return;
      }
      const key = path[0] ?? "";
      const exact = path.join(".");
      labels.add(
        exact === "sections.intro.heading"
          ? "Title"
          : exact === "sections.intro.subheading"
            ? "Subtitle"
            : path.at(-1) === "visible" ||
                (key === "status" && entry.collection !== "projects")
              ? "Visibility"
              : (names[key] ?? "Properties"),
      );
    };
    compareFields(previous, next);
    if (
      typeof entry.body === "string" &&
      comparableBody(entry.body) !== comparableBody(parsed.body)
    )
      labels.add("Body");
    // A parser/schema can discard unsupported YAML keys. Do not assert a complete
    // semantic comparison when their published source or the body is unavailable.
    const unknownKeys = Object.keys(
      parsed.data as Record<string, unknown>,
    ).some((key) => !(key in next));
    if (!labels.size && (typeof entry.body !== "string" || unknownKeys))
      return undefined;
    return [
      "Title",
      "Subtitle",
      "Body",
      "Visibility",
      "Tags",
      "Properties",
    ].filter((label) => labels.has(label));
  } catch {
    return undefined;
  }
}

/** Project current snapshots only. Never serialize private source into list/search props.
 * Without the published records, a draft alone can't say whether it is live. */
export function projectEditorialInventory(
  entries: InventoryEntry[],
  drafts: Array<Draft | InventoryDraftMetadata>,
  { publishedUnavailable = false }: { publishedUnavailable?: boolean } = {},
): ProjectedRecord[] {
  const privateByPath = new Map<string, Draft | InventoryDraftMetadata>();
  for (const draft of drafts) {
    const previous = privateByPath.get(draft.key);
    if (!previous || draft.revision > previous.revision)
      privateByPath.set(draft.key, draft);
  }
  const records = new Map<string, ProjectedRecord>();
  const add = (entry: InventoryEntry, isPrivateOnly = false) => {
    const identity = inventoryIdentity(entry);
    if (!identity) return;
    const stored = privateByPath.get(editorialRecordPath(identity));
    // Only what is off the website can be deleted. Whatever a deleted draft
    // said about something live no longer matters.
    const isOnSite =
      !isPrivateOnly &&
      LIVE_STATES.has(
        String(
          entry.collection === "projects"
            ? entry.data.public_state
            : entry.collection === "writing"
              ? entry.data.status
              : "published",
        ),
      );
    const deleted = stored != null && stored.discardedAt !== null && !isOnSite;
    const draft = stored?.discardedAt === null || deleted ? stored : undefined;
    const privateMetadata =
      draft && ("source" in draft ? inventoryDraftMetadata(draft) : draft);
    const privateUpdatedAt = draft ? timestamp(draft.updatedAt) : undefined;
    const changesPending =
      !deleted && (privateMetadata?.changesPending ?? false);
    const status = deleted
      ? DELETED
      : isPrivateOnly
        ? publishedUnavailable
          ? "unknown"
          : "draft"
        : entry.collection === "projects"
          ? (text(entry.data.public_state) ?? "hidden")
          : entry.collection === "writing" &&
              text(entry.data.status) !== "published"
            ? // Unpublished writing keeps status draft in its hidden revision.
              "hidden"
            : "published";
    const publishedUpdated = isPrivateOnly
      ? undefined
      : latestPublishedUpdate(entry, status);
    const rawVisibility = privateMetadata?.visibility;
    const visibilityValues =
      entry.collection === "projects"
        ? ["featured", "listed", "hidden"]
        : ["draft", "scheduled", "published"];
    const visibility =
      typeof rawVisibility === "string" &&
      visibilityValues.includes(rawVisibility)
        ? rawVisibility
        : undefined;
    records.set(`${entry.collection}:${entry.id}`, {
      collection: entry.collection,
      id: entry.id,
      ...(entry.collection === "projects"
        ? {
            projectIdentity: draft
              ? privateMetadata?.projectIdentity
              : projectRecordIdentity(entry.data),
          }
        : {}),
      ...(entry.collection === "writing" &&
      status === "published" &&
      !isPrivateOnly
        ? {
            publishedSlug: text(entry.data.slug) ?? entry.id,
            formerSlugs: formerSlugs(entry),
          }
        : {}),
      ...(entry.collection === "projects" && isOnSite
        ? { projectPlace: projectPlace(entry) }
        : {}),
      title: privateMetadata?.title ?? text(entry.data.title) ?? entry.id,
      summary:
        privateMetadata?.summary ??
        editorialRecordSummary(identity, entry.data) ??
        "",
      section: sections[entry.collection],
      status,
      href: `/content/${entry.collection}/${encodeURIComponent(entry.id)}`,
      updated:
        changesPending && privateUpdatedAt
          ? { at: privateUpdatedAt, source: "private" }
          : publishedUpdated,
      publishedUpdated,
      changesPending,
      ...(!isPrivateOnly && draft && "source" in draft && changesPending
        ? { changedFields: inventoryChangedFields(entry, draft.source) }
        : {}),
      ...(draft ? { privateRevision: draft.revision, privateUpdatedAt } : {}),
      ...(text(visibility) ? { intendedVisibility: text(visibility) } : {}),
      capabilities: { editable: true, previewable: true, reviewOnly: false },
    });
  };
  entries.forEach((entry) => add(entry));
  for (const draft of privateByPath.values()) {
    const match = /^content\/public\/(writing|projects)\/([^/]+)\.md$/u.exec(
      draft.key,
    );
    if (match && !records.has(`${match[1]}:${match[2]}`))
      add({ collection: match[1]!, id: match[2]!, data: {} }, true);
  }
  return [...records.values()];
}

export function editorialInventoryGroups(records: ProjectedRecord[]) {
  return [
    { name: "pages", href: libraryPath("pages"), records },
    {
      name: "website",
      href: libraryPath("website"),
      records: records.filter(
        (record) => !["writing", "projects"].includes(record.collection),
      ),
    },
    {
      name: "work",
      href: libraryPath("work"),
      records: records.filter((record) => record.collection === "projects"),
    },
    {
      name: "writing",
      href: libraryPath("writing"),
      records: records.filter((record) => record.collection === "writing"),
    },
    {
      name: "systems",
      href: libraryPath("systems"),
      records: records.filter((record) => record.collection === "systemsPage"),
    },
  ];
}
export function editorialInventorySearch(
  records: ProjectedRecord[],
  status?: EditorialInventoryStatus,
) {
  return records
    .filter((record) => !isDeleted(record))
    .map((record) => ({
      id: `content:${record.collection}:${record.id}`,
      label: record.title,
      domain: "content" as const,
      kind: record.collection,
      currentFact: record.changesPending
        ? `${record.status}; changes pending`
        : record.status,
      source: record.privateRevision
        ? "private and published content inventory"
        : "content inventory",
      freshness:
        status?.published === "unavailable" ||
        (status?.drafts !== undefined && status.drafts !== "ready")
          ? "partial"
          : "current",
      href: record.href,
      ...(record.projectIdentity
        ? { projectIdentity: record.projectIdentity }
        : {}),
      keywords: [
        record.id,
        record.collection,
        record.summary ?? "",
        record.status,
      ],
    }));
}

/** The latest draft of every record; no history, media or operational sources.
 * One failed or late collection leaves the others usable. */
export async function readInventoryDrafts(storage: {
  listWritingDrafts(): Promise<Draft[]>;
  listProjectDrafts(): Promise<Draft[]>;
  listPageDrafts(): Promise<Draft[]>;
}) {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("editorial_inventory_timeout")),
      15_000,
    );
  });
  try {
    const reads = await Promise.allSettled(
      [
        () => storage.listWritingDrafts(),
        () => storage.listProjectDrafts(),
        () => storage.listPageDrafts(),
      ].map((read) => Promise.race([Promise.resolve().then(read), deadline])),
    );
    return {
      drafts: reads.flatMap((read) =>
        read.status === "fulfilled" ? read.value : [],
      ),
      unavailable: reads.some((read) => read.status === "rejected"),
    };
  } finally {
    clearTimeout(timer!);
  }
}
