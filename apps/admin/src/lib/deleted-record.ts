import { parseEditorialIdentity } from "@anipotts/content/editorial/identity";
import type { EditorialRecord } from "@anipotts/content/editorial/record";

import { editorialAdminJson, readEditorialCsrf } from "./editorial-client";
import { discardBody } from "./response-body";

const KEY = "admin:deleted-record";

/** The record that was just deleted, so the library it returns to can offer
 * it back. It holds no title or text. */
export type DeletedRecord = { record: EditorialRecord; revision: number };

export function rememberDeleted(deleted: DeletedRecord) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(deleted));
  } catch {
    /* Without storage the Deleted filter still has it. */
  }
}

/** Read once: a later visit or a reload does not offer it again. */
export function takeDeleted(): DeletedRecord | null {
  try {
    const stored = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const value = JSON.parse(stored ?? "null") as Partial<DeletedRecord> | null;
    const record = parseEditorialIdentity(value?.record);
    return record && Number.isSafeInteger(value?.revision)
      ? { record, revision: value!.revision! }
      : null;
  } catch {
    return null;
  }
}

/** Brings a deleted record back as a private draft, never onto the website. */
export async function restoreDeleted({ record, revision }: DeletedRecord) {
  const response = await editorialAdminJson(
    `/api/editorial/restore?${new URLSearchParams(record)}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        "X-Editorial-CSRF": await readEditorialCsrf(AbortSignal.timeout(15000)),
      },
      body: JSON.stringify({ expectedRevision: revision }),
    },
  );
  discardBody(response);
  if (!response.ok) throw new Error("restore refused");
}
