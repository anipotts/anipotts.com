import { PRIVATE_MEDIA_PREFIX } from "./media-store";

/** Tables and image chunks the object kept before D1 and R2 held every draft
 * and private image. Compared with D1 on 2026-12-28 before this ran. */
const TABLES = [
  "drafts",
  "revisions",
  "conflicts",
  "save_requests",
  "save_request_identities",
  "direct_published_bases",
];

/** Deletes the object's own old copy, once. Keeps all of it when the private
 * bucket lacks any of its images. Nothing else in the object is touched. */
export async function deleteOldObjectCopy(
  storage: DurableObjectStorage,
  images: R2Bucket,
): Promise<"deleted" | "absent" | "kept"> {
  const present = storage.sql
    .exec<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${TABLES.map(() => "?").join(",")})`,
      ...TABLES,
    )
    .toArray();
  if (!present.length) return "absent";
  // media:<id> describes an image and media:<id>:<n> holds one part of it.
  const keys = [...(await storage.list({ prefix: "media:" })).keys()];
  const ids = new Set(keys.map((key) => key.split(":")[1]!));
  for (const id of ids)
    if (!(await images.head(`${PRIVATE_MEDIA_PREFIX}${id}`))) return "kept";
  for (let start = 0; start < keys.length; start += 128)
    await storage.delete(keys.slice(start, start + 128));
  // Tables go last: they mark an unfinished cleanup for the next start.
  storage.transactionSync(() => {
    for (const { name } of present) storage.sql.exec(`DROP TABLE ${name}`);
  });
  return "deleted";
}
