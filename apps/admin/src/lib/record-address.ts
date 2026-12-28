import { setEditorialField } from "@anipotts/content/editorial/source";
import type { UnpublishableRecord } from "./editorial-visibility";
import { setOptionalField } from "./optional-field";

/** An address as it is typed: lowercase, hyphens for anything else, and a
 * trailing hyphen kept so the next word can follow it. */
export function typedAddress(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-/u, "")
    .slice(0, 120);
}

/** Where a piece will live on the website. The record keeps its own id, so
 * this can change until the first publish; after that links depend on it. */
export function setRecordAddress(
  record: UnpublishableRecord,
  source: string,
  address: string,
): string {
  const next = setOptionalField(
    source,
    "slug",
    address === record.id ? "" : address,
  );
  return record.kind === "work"
    ? setEditorialField(next, ["detail_path"], `/work/${address}`)
    : next;
}
