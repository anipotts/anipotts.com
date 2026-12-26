import { z } from "zod";
import { MAX_RECORD_ID, PAGE_IDS, RECORD_ID } from "./identity.js";

/** A record's identity and the source size bound, apart from the source
 * parser in ./source, so a browser can check identities and sizes without
 * loading the YAML and Markdown parsers. ./source re-exports all of it. */
export { MAX_SOURCE_BYTES } from "./limits.js";
const recordId = z.string().regex(RECORD_ID).max(MAX_RECORD_ID);

export const editorialRecordSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("page"),
      id: z.enum(PAGE_IDS),
    })
    .strict(),
  z.object({ kind: z.literal("work"), id: recordId }).strict(),
  z.object({ kind: z.literal("writing"), id: recordId }).strict(),
]);
export type EditorialRecord = z.infer<typeof editorialRecordSchema>;
