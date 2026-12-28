import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import type { UnpublishableRecord } from "./editorial-visibility";
import { setOptionalField } from "./optional-field";
import { setRecordAddress } from "./record-address";

/** Addresses tried before giving up: `piece-copy`, `piece-copy-2` and on. */
const LAST_ATTEMPT = 9;

/** The same piece under another title and address, off the website and with
 * nothing that ties it to where the first one is listed. */
export function copiedSource(
  copy: UnpublishableRecord,
  source: string,
  title: string,
): string {
  let next = setEditorialField(source, ["title"], title);
  next = setRecordAddress(copy, next, copy.id);
  if (copy.kind === "work") {
    next = setEditorialField(next, ["public_state"], "hidden");
    return setEditorialField(next, ["homepage_placement"], "none");
  }
  next = setEditorialField(next, ["status"], "draft");
  next = setOptionalField(next, "published_at", "");
  return setOptionalField(next, "scheduled_at", "");
}

/** Stores a copy at the first free address and says where it went. `store`
 * answers false when the address is taken. */
export async function copyRecord(
  record: UnpublishableRecord,
  source: string,
  store: (
    copy: UnpublishableRecord,
    source: string,
    title: string,
  ) => Promise<boolean>,
): Promise<UnpublishableRecord> {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  const name = typeof data.title === "string" ? data.title.trim() : "";
  const title = `${name || (record.kind === "work" ? "Untitled project" : "Untitled article")} copy`;
  const stem = record.id.slice(0, 110).replace(/-+$/u, "");
  for (let attempt = 1; attempt <= LAST_ATTEMPT; attempt++) {
    const copy = {
      ...record,
      id: `${stem}-copy${attempt === 1 ? "" : `-${attempt}`}`,
    };
    if (await store(copy, copiedSource(copy, source, title), title))
      return copy;
  }
  throw new Error("no free address");
}
