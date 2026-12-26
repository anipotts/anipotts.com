import {
  editorialRecordPath,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import {
  getPublishedInventory,
  getPublishedRecord,
  type PublicationDatabase,
  type PublishedSnapshot,
} from "@anipotts/content/editorial/direct-publication";
import { publicationSourceHash } from "@anipotts/content/editorial/publication-contract";
import {
  validateEditorialSnapshot,
  type EditorialSourceRecord,
} from "@anipotts/content/editorial/snapshot";
import { gitBlobSha1 } from "./crypto";
import { newRecordSource } from "./editorial-collections";

type Inventory = { version: number; publications: PublishedSnapshot[] };
export async function publishedBaseFromInventory(
  inventory: Inventory,
  record: EditorialRecord,
) {
  const path = editorialRecordPath(record);
  const published = inventory.publications.find(
    (entry) => editorialRecordPath(entry.record) === path,
  );
  if (!published && record.kind !== "writing" && record.kind !== "work")
    throw new Error("record_not_found");
  const source = published?.source ?? newRecordSource(record);
  return {
    source,
    // Compatibility with existing private save envelopes only. Direct activation
    // is bound to publicationId/sourceSha256, never this legacy Git-shaped field.
    baseCommit:
      import.meta.env.PUBLIC_RELEASE_SHA ||
      "0000000000000000000000000000000000000000",
    baseFileHash: published ? gitBlobSha1(source) : null,
    publicationId: published?.publicationId ?? null,
    sourceSha256: await publicationSourceHash(source),
    inventoryVersion: inventory.version,
  };
}

export async function readPublishedBase(
  db: PublicationDatabase,
  record: EditorialRecord,
) {
  const { version, publication } = await getPublishedRecord(db, record);
  return publishedBaseFromInventory(
    { version, publications: publication ? [publication] : [] },
    record,
  );
}

export async function validatePublishedCandidate(
  db: PublicationDatabase,
  record: EditorialRecord,
  source: string,
) {
  const inventory = await getPublishedInventory(db);
  const baseline = await publishedBaseFromInventory(inventory, record);
  const merged = new Map<string, EditorialSourceRecord>(
    inventory.publications.map((entry) => [
      editorialRecordPath(entry.record),
      entry,
    ]),
  );
  merged.set(editorialRecordPath(record), { record, source });
  const issues = validateEditorialSnapshot([...merged.values()]);
  return {
    valid: issues.length === 0,
    issues,
    inventoryVersion: inventory.version,
    baseline,
  };
}
