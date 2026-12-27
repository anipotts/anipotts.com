import type {
  Draft,
  DraftBase,
  SaveDraft,
  SaveResult,
  HistoryPage,
  HistoryPageOptions,
} from "./draft-store";
import {
  editorialRecordPath,
  MAX_SOURCE_BYTES,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import { sha256Hex } from "../lib/crypto";
import { MAX_HISTORY_PAGE_BYTES } from "../lib/editorial-response-bounds";
import type { EditorialDirectory } from "@anipotts/content/editorial/layout";

/** Private authoring tables in DRAFTS_DB, created by migrations/drafts. The
 * existing named object serializes calls; D1 batches commit source, immutable
 * history and retry receipts together. */
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const columns =
  "key,source,basePublicationId,baseSourceSha256,revision,updatedAt,discardedAt";
/** baseCommit is NOT NULL until its column goes. Nothing reads this value. The
 * previous release accepts it, so rolling back stays safe. */
const UNUSED_BASE_COMMIT = "0".repeat(40);
type DraftRow = Draft & { baseFileHash: string | null };
function fromRow({ baseFileHash, ...draft }: DraftRow): Draft {
  return draft.baseSourceSha256 === null
    ? { ...draft, legacyBaseFileHash: baseFileHash }
    : draft;
}
/** History is immutable, so an entry from before migration 0005 keeps its old
 * fields in storage and reads as having no known base. */
type StoredSnapshot = Omit<Draft, keyof DraftBase> &
  Partial<DraftBase> & { baseCommit?: string; baseFileHash?: string | null };
function fromSnapshot(json: string): Draft {
  const { baseCommit, baseFileHash, ...draft } = JSON.parse(
    json,
  ) as StoredSnapshot;
  return {
    ...draft,
    basePublicationId: draft.basePublicationId ?? null,
    baseSourceSha256: draft.baseSourceSha256 ?? null,
  };
}
type SaveIdentity = {
  key: string;
  payloadHash: string;
  clientHash: string | null;
  outcome: string;
  revision: number | null;
  legacyResult: string | null;
};
/** An unknown base has neither field. A publication always comes with a hash. */
function validBase({ basePublicationId, baseSourceSha256 }: DraftBase) {
  if (basePublicationId !== null && !basePublicationId) return false;
  return baseSourceSha256 === null
    ? basePublicationId === null
    : SHA256.test(baseSourceSha256);
}
export class D1DraftRepository {
  constructor(
    private db: D1Database,
    private store: string,
  ) {}
  private stmt(sql: string, ...values: unknown[]) {
    return this.db.prepare(sql).bind(this.store, ...values);
  }
  async get(record: EditorialRecord) {
    return this.read(editorialRecordPath(record));
  }
  private async read(key: string) {
    const row = await this.stmt(
      `SELECT ${columns},baseFileHash FROM editorial_drafts WHERE store=? AND key=?`,
      key,
    ).first<DraftRow>();
    return row && fromRow(row);
  }
  /** Every draft, deleted ones included, so the library can offer them back. */
  async list(kind?: EditorialDirectory) {
    const prefix = kind ? `content/public/${kind}/%` : "content/public/%";
    const result = await this.stmt(
      `SELECT ${columns},baseFileHash FROM editorial_drafts WHERE store=? AND key LIKE ? ORDER BY updatedAt DESC`,
      prefix,
    ).all<DraftRow>();
    if (!result.success) throw new Error("draft_inventory_unavailable");
    return result.results.map(fromRow);
  }
  private async snapshot(key: string, revision: number) {
    const row = await this.stmt(
      "SELECT snapshot FROM editorial_draft_history WHERE store=? AND key=? AND revision=?",
      key,
      revision,
    ).first<{ snapshot: string }>();
    return row?.snapshot ?? null;
  }
  private writes({ legacyBaseFileHash: _legacy, ...draft }: Draft) {
    return [
      this.stmt(
        `INSERT INTO editorial_drafts (store,${columns},baseCommit) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(store,key) DO UPDATE SET source=excluded.source,basePublicationId=excluded.basePublicationId,baseSourceSha256=excluded.baseSourceSha256,revision=excluded.revision,updatedAt=excluded.updatedAt,discardedAt=excluded.discardedAt`,
        draft.key,
        draft.source,
        draft.basePublicationId,
        draft.baseSourceSha256,
        draft.revision,
        draft.updatedAt,
        draft.discardedAt,
        UNUSED_BASE_COMMIT,
      ),
      this.stmt(
        "INSERT INTO editorial_draft_history VALUES (?,?,?,?)",
        draft.key,
        draft.revision,
        JSON.stringify(draft),
      ),
    ];
  }
  async save(input: SaveDraft, rebase = false): Promise<SaveResult> {
    let key: string;
    try {
      key = editorialRecordPath(input.record);
    } catch {
      return { ok: false, code: "invalid_draft_request" };
    }
    if (
      typeof input.source !== "string" ||
      new TextEncoder().encode(input.source).byteLength > MAX_SOURCE_BYTES ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 0 ||
      !validBase(input) ||
      !uuid.test(input.requestId)
    )
      return { ok: false, code: "invalid_draft_request" };
    // The server derives the base, and a publish can move it between a save and
    // its retry. Only what the caller sent identifies the request.
    const clientHash = await sha256Hex(
      JSON.stringify({
        key,
        source: input.source,
        expectedRevision: input.expectedRevision,
        ...(rebase ? { rebase: true } : {}),
      }),
    );
    const identity = await this.stmt(
      "SELECT * FROM editorial_draft_identities WHERE store=? AND id=?",
      input.requestId,
    ).first<SaveIdentity>();
    if (identity) {
      if (
        identity.key !== key ||
        (identity.clientHash
          ? identity.clientHash !== clientHash
          : !(await this.matchesOldSave(identity, input, rebase)))
      )
        return { ok: false, code: "idempotency_key_reused" };
      const hot = await this.stmt(
        "SELECT result FROM editorial_draft_requests WHERE store=? AND id=?",
        input.requestId,
      ).first<{ result: string }>();
      if (hot) return JSON.parse(hot.result);
      if (identity.legacyResult) return JSON.parse(identity.legacyResult);
      if (identity.outcome === "conflict" || identity.revision === null)
        return { ok: false, code: "save_reconciliation_required" };
      const saved = await this.snapshot(key, identity.revision);
      return saved
        ? { ok: true, draft: fromSnapshot(saved) }
        : { ok: false, code: "save_reconciliation_required" };
    }
    const legacyConflict = await this.stmt(
      "SELECT key,source,expectedRevision FROM editorial_draft_conflicts WHERE store=? AND id=?",
      input.requestId,
    ).first<{ key: string; source: string; expectedRevision: number }>();
    if (legacyConflict)
      return {
        ok: false,
        code:
          legacyConflict.key === key &&
          legacyConflict.source === input.source &&
          legacyConflict.expectedRevision === input.expectedRevision
            ? "save_reconciliation_required"
            : "idempotency_key_reused",
      };
    const current = await this.read(key);
    let result: SaveResult;
    const statements: D1PreparedStatement[] = [];
    if (
      (current?.revision ?? 0) !== input.expectedRevision ||
      (current !== null && current.discardedAt !== null) ||
      (rebase && current === null)
    ) {
      statements.push(
        this.stmt(
          "INSERT INTO editorial_draft_conflicts VALUES (?,?,?,?,?,?)",
          input.requestId,
          key,
          input.source,
          input.expectedRevision,
          Date.now(),
        ),
      );
      result = {
        ok: false,
        code: "revision_conflict",
        current,
        conflictId: input.requestId,
      };
    } else {
      if (
        !rebase &&
        current &&
        // The first save of an older draft gives it a base it did not have.
        current.baseSourceSha256 !== null &&
        (current.basePublicationId !== input.basePublicationId ||
          current.baseSourceSha256 !== input.baseSourceSha256)
      )
        return { ok: false, code: "draft_base_changed" };
      const draft: Draft = {
        key,
        source: input.source,
        basePublicationId: input.basePublicationId,
        baseSourceSha256: input.baseSourceSha256,
        revision: input.expectedRevision + 1,
        updatedAt: Date.now(),
        discardedAt: null,
      };
      statements.push(...this.writes(draft));
      result = { ok: true, draft };
    }
    statements.push(
      this.stmt(
        "INSERT INTO editorial_draft_identities VALUES (?,?,?,?,?,?,?,?)",
        input.requestId,
        key,
        clientHash,
        clientHash,
        result.ok ? "saved" : "conflict",
        result.ok ? result.draft.revision : (result.current?.revision ?? null),
        result.ok ? null : JSON.stringify(result),
      ),
      this.stmt(
        "INSERT INTO editorial_draft_requests VALUES (?,?,?,?,?)",
        input.requestId,
        key,
        clientHash,
        JSON.stringify(result),
      ),
    );
    statements.push(
      this.stmt(
        "DELETE FROM editorial_draft_requests WHERE store=? AND key=? AND id NOT IN (SELECT id FROM editorial_draft_requests WHERE store=? AND key=? ORDER BY rowid DESC LIMIT 100)",
        key,
        this.store,
        key,
      ),
    );
    await this.db.batch(statements);
    return result;
  }
  /** Saves from before clientHash hashed the old base fields too. The history
   * entry that save wrote still has them; a conflict kept its text instead. */
  private async matchesOldSave(
    identity: SaveIdentity,
    input: SaveDraft,
    rebase: boolean,
  ) {
    if (identity.outcome === "conflict") {
      const kept = await this.conflict(input.record, input.requestId);
      return (
        kept?.source === input.source &&
        kept.expectedRevision === input.expectedRevision
      );
    }
    const saved =
      identity.revision === null
        ? null
        : await this.snapshot(identity.key, identity.revision);
    if (!saved) return false;
    const { baseCommit, baseFileHash } = JSON.parse(saved) as StoredSnapshot;
    return (
      identity.payloadHash ===
      (await sha256Hex(
        JSON.stringify({
          key: identity.key,
          source: input.source,
          expectedRevision: input.expectedRevision,
          baseCommit,
          baseFileHash,
          ...(rebase ? { rebase: true } : {}),
        }),
      ))
    );
  }
  async historyPage(
    record: EditorialRecord,
    options: HistoryPageOptions = {},
  ): Promise<HistoryPage> {
    const key = editorialRecordPath(record),
      limit = options.limit ?? 100,
      before = options.beforeRevision ?? Number.MAX_SAFE_INTEGER;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(before) ||
      before < 1
    )
      throw new Error("invalid_history_page");
    const rows = (
      await this.stmt(
        "SELECT snapshot FROM editorial_draft_history WHERE store=? AND key=? AND revision<? ORDER BY revision DESC LIMIT ?",
        key,
        before,
        limit + 1,
      ).all<{ snapshot: string }>()
    ).results;
    const history: Draft[] = [];
    let bytes = 0;
    for (const row of rows) {
      const n = new TextEncoder().encode(row.snapshot).byteLength;
      if (
        history.length === limit ||
        (history.length > 0 && bytes + n > MAX_HISTORY_PAGE_BYTES)
      )
        return { history, nextBeforeRevision: history.at(-1)!.revision };
      history.push(fromSnapshot(row.snapshot));
      bytes += n;
    }
    return { history, nextBeforeRevision: null };
  }
  conflict(record: EditorialRecord, id: string) {
    return this.stmt(
      "SELECT source,expectedRevision FROM editorial_draft_conflicts WHERE store=? AND key=? AND id=?",
      editorialRecordPath(record),
      id,
    ).first<{ source: string; expectedRevision: number }>();
  }
  async lifecycle(record: EditorialRecord, revision: number, discard: boolean) {
    const current = await this.get(record);
    if (!current || current.revision !== revision)
      throw new Error("revision_conflict");
    const draft = {
      ...current,
      revision: revision + 1,
      updatedAt: Date.now(),
      discardedAt: discard ? Date.now() : null,
    };
    await this.db.batch(this.writes(draft));
    return draft;
  }
  async updateBase(
    record: EditorialRecord,
    source: string,
    publicationId: string,
    version: number,
  ) {
    const key = editorialRecordPath(record);
    await this.db.batch([
      this.db
        .prepare(
          "UPDATE editorial_drafts SET basePublicationId=?,baseSourceSha256=? WHERE store=? AND key=? AND NOT EXISTS (SELECT 1 FROM editorial_draft_bases WHERE store=? AND key=? AND inventoryVersion>=?)",
        )
        .bind(
          publicationId,
          await sha256Hex(source),
          this.store,
          key,
          this.store,
          key,
          version,
        ),
      this.stmt(
        "INSERT INTO editorial_draft_bases VALUES (?,?,?,?) ON CONFLICT(store,key) DO UPDATE SET publicationId=excluded.publicationId,inventoryVersion=excluded.inventoryVersion WHERE inventoryVersion<excluded.inventoryVersion",
        key,
        publicationId,
        version,
      ),
    ]);
  }
  async status() {
    return this.stmt(
      "SELECT completedAt,summary FROM editorial_draft_moves WHERE store=? AND part='drafts'",
    ).first<{ completedAt: number; summary: string }>();
  }
}
