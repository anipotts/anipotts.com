import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import { canUnpublish, type UnpublishableRecord } from "./editorial-visibility";
import { removeField, setOptionalField } from "./optional-field";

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

type Addresses = { slug?: unknown; former_slugs?: unknown };

/** The address a source gives its record, and the ones it had before. */
export function recordAddresses(record: UnpublishableRecord, source: string) {
  const data = parseEditorialSource(source).data as Addresses;
  return {
    address: typeof data.slug === "string" ? data.slug : record.id,
    former: Array.isArray(data.former_slugs)
      ? data.former_slugs.filter((slug) => typeof slug === "string")
      : [],
  };
}

/** Where a piece lives on the website. The record keeps its own id. Every
 * address it was published at stays in the source, so those links forward. */
export function setRecordAddress(
  record: UnpublishableRecord,
  source: string,
  address: string,
  publishedSource?: string,
): string {
  let next = setOptionalField(
    source,
    "slug",
    address === record.id ? "" : address,
  );
  const published =
    publishedSource === undefined
      ? null
      : recordAddresses(record, publishedSource);
  const former = published
    ? [...new Set([...published.former, published.address])].filter(
        (slug) => slug !== address,
      )
    : [];
  next = former.length
    ? setEditorialField(next, ["former_slugs"], former)
    : removeField(next, "former_slugs");
  return record.kind === "work"
    ? setEditorialField(next, ["detail_path"], `/work/${address}`)
    : next;
}

/** An older text put back over a published one. If its address differs from
 * the live one, the live one forwards to it. Unreadable text stays as it is. */
export function forwardedSource(
  record: EditorialRecord,
  source: string,
  publishedSource: string,
): string {
  if (!canUnpublish(record)) return source;
  try {
    return setRecordAddress(
      record,
      source,
      recordAddresses(record, source).address,
      publishedSource,
    );
  } catch {
    return source;
  }
}
