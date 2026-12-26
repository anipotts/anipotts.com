import type { PublishedSnapshot } from "@anipotts/content/editorial/direct-publication";
import {
  parseEditorialSource,
  validateEditorialSource,
} from "@anipotts/content/editorial/source";
import type { InventoryEntry } from "./editorial-inventory-projection";
import { recordCollection } from "./editorial-collections";

/** Every record the content store holds, including hidden ones, with the time
 * and publication id it was published under. */
export function publishedInventoryEntries(
  publications: PublishedSnapshot[],
  { includeBody = true }: { includeBody?: boolean } = {},
): InventoryEntry[] {
  return publications.map(({ record, source, publishedAt, publicationId }) => {
    const validated = validateEditorialSource(record, source);
    if (!validated.success) throw new Error("invalid_published_content");
    const collection = recordCollection(record);
    if (!collection) throw new Error("unsupported_published_record");
    return {
      collection,
      id: record.id,
      data: validated.data as Record<string, unknown>,
      ...(includeBody ? { body: parseEditorialSource(source).body } : {}),
      publishedAt,
      publicationId,
    };
  });
}
