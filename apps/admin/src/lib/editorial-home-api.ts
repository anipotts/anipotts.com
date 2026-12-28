import { adminMutationOrigin } from "./admin-request-origin";
import { z } from "astro/zod";
import {
  MAX_SOURCE_BYTES,
  editorialRecordSchema,
  type EditorialRecord,
  validateEditorialSource,
} from "@anipotts/content/editorial/source";
import type {
  Draft,
  DraftBase,
  EditorialDraftStore,
} from "../editorial/draft-store";
import { gitBlobSha1 } from "./crypto";
import { newRecordSource } from "./editorial-collections";
import type { StartDirectPublication } from "./editorial-publication-status";
import {
  checkEditorialMutation,
  issueEditorialCsrf,
  privateJson as json,
  readEditorialJson,
} from "./editorial-security";
import { OPERATION_ID, POSITIVE_INTEGER } from "./patterns";

export const homeRecord = { kind: "page", id: "home" } as const;
export type HomeBase = {
  source: string;
  publicationId: string | null;
  sourceSha256: string;
  inventoryVersion: number;
};
export type DraftStorage = Pick<
  EditorialDraftStore,
  | "get"
  | "save"
  | "rebase"
  | "history"
  | "historyPage"
  | "discard"
  | "restore"
  | "conflict"
>;
export type PublicationStorage = Pick<
  EditorialDraftStore,
  | "startDirectPublication"
  | "latestDirectPublication"
  | "directPublicationStatus"
  | "retryDirectPublication"
  | "cancelDirectPublication"
>;

// One schema per request body. A failure keeps the error code its action has
// always returned, and nothing outside a schema is read.
const safeInteger = z.number().int().safe();
const revisionBody = z.object({ expectedRevision: safeInteger.min(0) });
const operationBody = z.object({
  operationId: z.string().regex(OPERATION_ID),
});
const versionBody = z.object({ expectedVersion: safeInteger });
const disclosureBody = z.object({ discloseSource: z.literal(true) });
const reviewBody = z.object({
  reviewedSourceSha256: z.string(),
  expectedBaselineSha256: z.string(),
  expectedPublicationId: z.string().nullable(),
});
const createBody = z.object({
  title: z
    .string()
    .max(300)
    .refine((title) => title.trim() !== ""),
  /** The text of a copied record; a new one starts from its template. */
  source: z.string().optional(),
  requestId: z.string(),
});
const writeBody = z.object({ source: z.string(), requestId: z.string() });
const rebaseBody = z.object({
  expectedPublicationId: z.string().nullable(),
  expectedBaselineSha256: z.string(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T | null {
  const result = schema.safeParse(body);
  return result.success ? result.data : null;
}

/** Positive integer page parameters; null when one is malformed or too large. */
function pageParams<K extends string>(
  url: URL,
  cursor: K,
  maxLimit: number,
): Partial<Record<K | "limit", number>> | null {
  const options: Partial<Record<K | "limit", number>> = {};
  for (const name of [cursor, "limit"] as const) {
    const value = url.searchParams.get(name);
    if (value === null) continue;
    if (!POSITIVE_INTEGER.test(value) || !Number.isSafeInteger(Number(value)))
      return null;
    options[name] = Number(value);
  }
  return (options.limit ?? 0) > maxLimit ? null : options;
}

/** Starts a direct intent and answers with its stored status. */
async function startDirect(
  direct: PublicationStorage,
  input: StartDirectPublication,
): Promise<Response> {
  const result = await direct.startDirectPublication(input);
  if (!result.ok)
    return json(
      {
        error: result.code,
        ...("issues" in result ? { issues: result.issues } : {}),
        ...("publication" in result ? { publication: result.publication } : {}),
      },
      409,
    );
  return json(
    {
      publication: await direct.directPublicationStatus(
        input.record,
        result.publication.id,
      ),
    },
    202,
  );
}

function draftBase(published: HomeBase): DraftBase {
  return {
    basePublicationId: published.publicationId,
    baseSourceSha256: published.sourceSha256,
  };
}

/** A save keeps its draft's base. A draft from before migration 0005 gets one
 * here, if its old Git hash still matches what is published. Otherwise its base
 * stays unknown until the author publishes or compares it. */
async function saveBase(
  current: Draft | null,
  record: EditorialRecord,
  readBase: (record: EditorialRecord) => Promise<HomeBase>,
): Promise<DraftBase> {
  if (!current) return draftBase(await readBase(record));
  if (current.baseSourceSha256 !== null) return current;
  // Saving never depended on this read, so a failure must not stop it.
  const published = await readBase(record).catch(() => null);
  const matches =
    published !== null &&
    current.legacyBaseFileHash ===
      (published.publicationId === null ? null : gitBlobSha1(published.source));
  return matches
    ? draftBase(published)
    : { basePublicationId: null, baseSourceSha256: null };
}

/** Called only after owner verification. The browser never supplies a Git path or base. */
export async function homeEditorApi(
  request: Request,
  storage: DraftStorage,
  readBase: (record: EditorialRecord) => Promise<HomeBase>,
  publisher?: { storage: PublicationStorage; enabled: boolean },
): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.split("/").at(-1);
  const identity = editorialRecordSchema.safeParse(
    url.searchParams.has("kind") || url.searchParams.has("id")
      ? { kind: url.searchParams.get("kind"), id: url.searchParams.get("id") }
      : homeRecord,
  );
  if (!identity.success) return json({ error: "invalid_record" }, 400);
  const record = identity.data;
  const direct = publisher?.storage;
  if (request.method === "GET") {
    if (action === "csrf") return issueEditorialCsrf(request);
    if (action === "draft") return json({ draft: await storage.get(record) });
    if (action === "baseline") return json({ base: await readBase(record) });
    if (action === "history") {
      const options = pageParams(url, "beforeRevision", 100);
      if (!options) return json({ error: "invalid_history_page" }, 400);
      return json(await storage.historyPage(record, options));
    }
    if (action === "home" || action === "record") {
      const [base, draft] = await Promise.all([
        readBase(record),
        storage.get(record),
      ]);
      const publication = direct
        ? await direct.latestDirectPublication(record)
        : null;
      return json({
        base,
        draft,
        history: [],
        nextBeforeRevision: null,
        publication,
        publishing: publisher?.enabled ? "ready" : "not_configured",
        // The only publisher. Editor tabs opened before this release read it.
        publicationMode: "direct",
      });
    }
    if (action === "publication" && direct) {
      const id = url.searchParams.get("operationId");
      return json({
        publication: id
          ? await direct.directPublicationStatus(record, id)
          : await direct.latestDirectPublication(record),
      });
    }
    return json({ error: "not_found" }, 404);
  }
  if (request.method !== "POST")
    return json({ error: "method_not_allowed" }, 405);
  const rejection = checkEditorialMutation(
    request,
    adminMutationOrigin(request),
  );
  if (rejection) return json({ error: rejection }, 403);
  let body: unknown;
  try {
    body = await readEditorialJson(request, MAX_SOURCE_BYTES * 6 + 1024);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const revision = parse(revisionBody, body);
  if (!revision) return json({ error: "invalid_revision" }, 400);
  const { expectedRevision } = revision;
  if (action === "create") {
    const input = parse(createBody, body);
    if (
      (record.kind !== "writing" && record.kind !== "work") ||
      expectedRevision !== 0 ||
      !input
    )
      return json({ error: "invalid_request" }, 400);
    const base = await readBase(record);
    if (base.publicationId !== null)
      return json({ error: "record_exists" }, 409);
    if ((await storage.get(record))?.discardedAt != null)
      return json({ error: "record_deleted" }, 409);
    const result = await storage.save({
      record,
      source: input.source ?? newRecordSource(record, input.title),
      expectedRevision: 0,
      requestId: input.requestId,
      ...draftBase(base),
    });
    return json(result, result.ok ? 201 : 409);
  }
  if (
    action === "publish" ||
    action === "unpublish" ||
    action === "retry-publication" ||
    action === "cancel-publication"
  ) {
    if (!direct || !publisher?.enabled)
      return json({ error: "publisher_not_configured" }, 503);
    const operation = parse(operationBody, body);
    if (!operation) return json({ error: "invalid_request" }, 400);
    const { operationId } = operation;
    if (action === "unpublish") {
      const review = parse(reviewBody, body);
      if (!review) return json({ error: "invalid_request" }, 400);
      // The browser reviewed hashes only. The public source comes from the
      // server's own read, and the publisher checks it against both.
      const base = await readBase(record);
      return startDirect(direct, {
        record,
        operationId,
        // A record with no private draft still has an immutable revision.
        expectedRevision: Math.max(1, expectedRevision),
        ...review,
        action: "unpublish",
        baselineSource: base.source,
      });
    }
    if (action === "publish") {
      if (!parse(disclosureBody, body))
        return json({ error: "source_disclosure_required" }, 400);
      const review = parse(reviewBody, body);
      if (!review)
        return json({ error: "publication_review_upgrade_required" }, 409);
      return startDirect(direct, {
        record,
        operationId,
        expectedRevision,
        ...review,
      });
    }
    const version = parse(versionBody, body);
    if (!version) return json({ error: "invalid_request" }, 400);
    const { expectedVersion } = version;
    const result =
      action === "cancel-publication"
        ? await direct.cancelDirectPublication(
            record,
            operationId,
            expectedVersion,
          )
        : await direct.retryDirectPublication(
            record,
            operationId,
            expectedVersion,
          );
    return json(
      {
        ...result,
        publication: await direct.directPublicationStatus(record, operationId),
      },
      result.ok ? 202 : 409,
    );
  }
  if (action === "save" || action === "rebase") {
    const input = parse(writeBody, body);
    if (!input) return json({ error: "invalid_request" }, 400);
    let base: DraftBase;
    if (action === "rebase") {
      const published = await readBase(record);
      const reviewed = parse(rebaseBody, body);
      if (
        reviewed?.expectedPublicationId !== published.publicationId ||
        reviewed.expectedBaselineSha256 !== published.sourceSha256
      )
        return json({ error: "upstream_changed", base: published }, 409);
      base = draftBase(published);
    } else base = await saveBase(await storage.get(record), record, readBase);
    const result = await storage[action]({
      record,
      source: input.source,
      expectedRevision,
      requestId: input.requestId,
      basePublicationId: base.basePublicationId,
      baseSourceSha256: base.baseSourceSha256,
    });
    let valid = false;
    try {
      valid = validateEditorialSource(record, input.source).success;
    } catch {
      /* Invalid intermediate source is still privately saved. */
    }
    return json(
      { ...result, valid },
      result.ok
        ? 200
        : result.code === "revision_conflict" ||
            result.code === "save_reconciliation_required"
          ? 409
          : 400,
    );
  }
  if (action === "discard" || action === "restore") {
    try {
      return json({
        draft: await storage[action](record, expectedRevision),
      });
    } catch {
      return json(
        { error: "revision_conflict", current: await storage.get(record) },
        409,
      );
    }
  }
  return json({ error: "not_found" }, 404);
}
