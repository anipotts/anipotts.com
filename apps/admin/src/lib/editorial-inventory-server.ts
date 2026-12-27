import {
  getPublishedInventory,
  type PublicationDatabase,
} from "@anipotts/content/editorial/direct-publication";
import { publishedInventoryEntries } from "./editorial-published-inventory";
import { boundedRead } from "./bounded-read";
import { productionEditor } from "./editorial-server";
import {
  editorialInventoryGroups,
  editorialInventorySearch,
  isDeleted,
  projectEditorialInventory,
  readInventoryDrafts,
  type EditorialInventoryStatus,
  type InventoryDraftMetadata,
} from "./editorial-inventory-projection";

/** These local previews exercise each source failure without touching storage. */
export type InventoryFixture =
  "none" | "error" | "published-error" | "inventory-error" | undefined;
export function inventoryFixture(url: URL): InventoryFixture {
  if (!import.meta.env.DEV) return undefined;
  switch (url.searchParams.get("fixture")) {
    case "none":
      return "none";
    case "error":
      return "error";
    case "published-error":
      return "published-error";
    case "inventory-error":
      return "inventory-error";
    default:
      return undefined;
  }
}

const unavailableDrafts = { drafts: [], unavailable: true };
const CATALOG_DEADLINE_MS = 15_000;
const METADATA_DEADLINE_MS = 3_000;

/** Called only from the existing authorized editorial server layout/routes. */
export async function loadEditorialInventory(
  env: unknown,
  fixture?: InventoryFixture,
  purpose: "catalog" | "metadata" = "catalog",
) {
  if (fixture === "none") {
    return {
      records: [],
      groups: editorialInventoryGroups([]),
      searchEntries: [],
      status: {
        published: "ready",
        drafts: "ready",
      } satisfies EditorialInventoryStatus,
    };
  }
  const values =
    env && typeof env === "object" ? (env as Record<string, unknown>) : {};
  const small = purpose === "metadata";
  const deadline = small ? METADATA_DEADLINE_MS : CATALOG_DEADLINE_MS;

  const published = boundedRead(async () => {
    if (
      !values.CONTENT_DB ||
      fixture === "published-error" ||
      fixture === "inventory-error"
    )
      throw new Error("content_database_unavailable");
    const result = await getPublishedInventory(
      values.CONTENT_DB as PublicationDatabase,
    );
    return publishedInventoryEntries(result.publications, {
      includeBody: !small,
    });
  }, deadline);
  const drafts = (async () => {
    if (fixture === "error" || fixture === "inventory-error")
      return unavailableDrafts;
    try {
      const storage = productionEditor(env)?.storage;
      if (!storage) return unavailableDrafts;
      if (small) {
        const rows: InventoryDraftMetadata[] = await boundedRead(
          () => storage.listDraftInventoryMetadata(),
          deadline,
        );
        return { drafts: rows, unavailable: false };
      }
      return await readInventoryDrafts(storage);
    } catch {
      return unavailableDrafts;
    }
  })();
  const publishedResult = published.then(
    (rows) => ({ rows, unavailable: false }),
    () => ({ rows: [], unavailable: true }),
  );
  const [publicInventory, privateInventory] = await Promise.all([
    publishedResult,
    drafts,
  ]);
  const records = projectEditorialInventory(
    publicInventory.rows,
    privateInventory.drafts,
    { publishedUnavailable: publicInventory.unavailable },
  );
  const status: EditorialInventoryStatus = {
    published: publicInventory.unavailable ? "unavailable" : "ready",
    drafts: !privateInventory.unavailable
      ? "ready"
      : privateInventory.drafts.length
        ? "partial"
        : "unavailable",
  };
  return {
    records: records.filter((record) => !isDeleted(record)),
    groups: small ? [] : editorialInventoryGroups(records),
    searchEntries: editorialInventorySearch(records, status),
    status,
  };
}
