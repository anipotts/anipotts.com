import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import type { UnpublishableRecord } from "./editorial-visibility";
import { newRecordSource } from "./editorial-collections";

/** What clearing keeps: the title, the address, and where the record is
 * listed. Everything written under the title goes. */
const kept: Record<UnpublishableRecord["kind"], readonly string[]> = {
  writing: ["slug", "status", "published_at", "scheduled_at", "content_type"],
  work: [
    "slug",
    "year",
    "category",
    "role",
    "duration",
    "status",
    "kind",
    "public_state",
    "homepage_placement",
    "homepage_order",
    "sort_order",
    "catalog_group",
    "detail_path",
    "identity",
  ],
};

/** The record as if it had just been created under the same title. */
export function clearedSource(
  record: UnpublishableRecord,
  source: string,
): string {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  const title = typeof data.title === "string" ? data.title : undefined;
  return kept[record.kind].reduce(
    (next, field) =>
      data[field] === undefined
        ? next
        : setEditorialField(next, [field], data[field]),
    newRecordSource(record, title),
  );
}
