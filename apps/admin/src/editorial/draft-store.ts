import { D1DraftRepository } from "./d1-drafts";
import { RecoveryCoordinator } from "./recovery-coordinator";
import { DurableObject } from "cloudflare:workers";
import { EditorialMediaStore } from "./media-store";
import { moveDrafts, moveImages } from "./draft-move";
import { DirectPublisher } from "./direct-publisher";
import type { PublicationDatabase } from "@anipotts/content/editorial/direct-publication";
import type {
  DirectPublicationStatus,
  StartDirectPublication,
} from "../lib/editorial-publication-status";
import { reportRuntimeContract } from "../lib/runtime-contract";
import { inventoryDraftMetadata } from "./draft-inventory-metadata";
import type { EditorialDirectory } from "@anipotts/content/editorial/layout";
import type { EditorialRecord } from "@anipotts/content/editorial/source";

/** The published version a draft started from. An unpublished record has no
 * publication, and its hash is of the blank source it started from. */
export type DraftBase = {
  basePublicationId: string | null;
  /** Null only on a draft from before migration 0005 whose base is unknown. */
  baseSourceSha256: string | null;
};
export type Draft = DraftBase & {
  key: string;
  source: string;
  /** Present only while baseSourceSha256 is null: the old Git hash of the base,
   * or null when the record was unpublished. */
  legacyBaseFileHash?: string | null;
  revision: number;
  updatedAt: number;
  discardedAt: number | null;
};
export type SaveDraft = DraftBase & {
  record: EditorialRecord;
  source: string;
  expectedRevision: number;
  requestId: string;
};
export type SaveResult =
  | { ok: true; draft: Draft }
  | {
      ok: false;
      code: "revision_conflict";
      current: Draft | null;
      conflictId: string;
    }
  | {
      ok: false;
      code:
        | "invalid_draft_request"
        | "idempotency_key_reused"
        | "save_reconciliation_required"
        | "draft_base_changed";
    };

export type HistoryPage = {
  history: Draft[];
  nextBeforeRevision: number | null;
};
export type HistoryPageOptions = { beforeRevision?: number; limit?: number };

type DraftBindings = {
  CONTENT_DB?: D1Database;
  CONTENT_MEDIA?: R2Bucket;
  DRAFTS_DB?: D1Database;
  DRAFTS_MEDIA?: R2Bucket;
};

/** One object per site and environment serializes its editor's draft calls and
 * owns the durable publishing queue. Drafts live in DRAFTS_DB and private
 * images in DRAFTS_MEDIA, which only admin binds. The production object also
 * holds the drafts and images it stored before November 2026. No code reads
 * them, and deleting them needs its own approval. */
export class EditorialDraftStore extends DurableObject<unknown> {
  #recovery: RecoveryCoordinator;
  #repository: D1DraftRepository | null = null;
  #images: Promise<EditorialMediaStore> | null = null;
  #draftQueue: Promise<unknown> = Promise.resolve();
  #drafts<T>(work: (store: D1DraftRepository) => Promise<T>): Promise<T> {
    const operation = this.#draftQueue.then(async () => {
      if (!this.#repository) {
        const { CONTENT_DB, DRAFTS_DB } = this.env as DraftBindings;
        if (!CONTENT_DB || !DRAFTS_DB)
          throw new Error("content_database_unavailable");
        const store = this.ctx.id.toString();
        await moveDrafts(CONTENT_DB, DRAFTS_DB, store);
        this.#repository = new D1DraftRepository(DRAFTS_DB, store);
      }
      return work(this.#repository);
    });
    this.#draftQueue = operation.catch(() => {});
    return operation;
  }
  async draftStorageStatus() {
    return this.#drafts(async (store) => ({
      backend: "d1",
      migration: await store.status(),
    }));
  }
  /** Every image call shares one move. A failed move runs again on the next. */
  #mediaStore(): Promise<EditorialMediaStore> {
    this.#images ??= (async () => {
      const { CONTENT_MEDIA, DRAFTS_DB, DRAFTS_MEDIA } = this
        .env as DraftBindings;
      if (!CONTENT_MEDIA || !DRAFTS_DB || !DRAFTS_MEDIA)
        throw new Error("media_store_unavailable");
      await moveImages(
        CONTENT_MEDIA,
        DRAFTS_MEDIA,
        DRAFTS_DB,
        this.ctx.id.toString(),
      );
      return new EditorialMediaStore(DRAFTS_MEDIA);
    })().catch((error: unknown) => {
      this.#images = null;
      throw error;
    });
    return this.#images;
  }
  async saveMedia(bytes: Uint8Array) {
    return this.#recovery.writer("private-media", async () =>
      (await this.#mediaStore()).save(bytes),
    );
  }
  async readMedia(id: string) {
    return (await this.#mediaStore()).read(id);
  }
  #directPublisher() {
    const bindings = this.env as {
      CONTENT_DB?: PublicationDatabase;
      CONTENT_MEDIA?: R2Bucket;
      DRAFTS_MEDIA?: R2Bucket;
      EDITORIAL_ENABLED?: string;
      EDITORIAL_PUBLISH_ENABLED?: string;
    };
    if (!bindings.CONTENT_DB) throw new Error("publisher_not_configured");
    return new DirectPublisher(this.ctx.storage, {
      db: bindings.CONTENT_DB,
      media: bindings.CONTENT_MEDIA ?? null,
      canActivate: () =>
        bindings.EDITORIAL_ENABLED === "true" &&
        bindings.EDITORIAL_PUBLISH_ENABLED === "true" &&
        Boolean(bindings.CONTENT_MEDIA) &&
        Boolean(bindings.DRAFTS_MEDIA),
      readDraft: (record) => this.get(record),
      readMedia: (id) => this.readMedia(id),
      // Moves the draft's base only. Authored source and history never change,
      // and an older publication never replaces a newer base.
      acknowledge: (receipt) =>
        this.#drafts((store) =>
          store.updateBase(
            receipt.record,
            receipt.source,
            receipt.publicationId,
            receipt.expectedInventoryVersion + 1,
          ),
        ),
    });
  }
  /** Direct publishing is on only with every flag and binding it needs. */
  #directEnabled() {
    const values = this.env as Record<string, unknown>;
    return (
      values.EDITORIAL_ENABLED === "true" &&
      values.EDITORIAL_PUBLISH_ENABLED === "true" &&
      Boolean(values.CONTENT_DB) &&
      Boolean(values.CONTENT_MEDIA) &&
      Boolean(values.DRAFTS_DB) &&
      Boolean(values.DRAFTS_MEDIA)
    );
  }
  async startDirectPublication(input: StartDirectPublication) {
    if (!this.#directEnabled())
      return { ok: false as const, code: "publisher_not_configured" as const };
    return this.#recovery.writer("publication-start", () =>
      this.#directPublisher().start(input),
    );
  }
  async latestDirectPublication(
    record: EditorialRecord,
  ): Promise<DirectPublicationStatus | null> {
    return DirectPublisher.readStatus(this.ctx.storage, record);
  }
  async directPublicationStatus(
    record: EditorialRecord,
    id: string,
  ): Promise<DirectPublicationStatus | null> {
    return DirectPublisher.readStatus(this.ctx.storage, record, id);
  }
  async retryDirectPublication(
    record: EditorialRecord,
    id: string,
    expectedVersion: number,
  ) {
    if (!this.#directEnabled())
      return { ok: false as const, code: "publisher_not_configured" as const };
    return (await this.#recovery.writer("publication-retry", () =>
      this.#directPublisher().retry(record, id, expectedVersion),
    ))
      ? { ok: true as const }
      : { ok: false as const, code: "publication_conflict" as const };
  }
  async cancelDirectPublication(
    record: EditorialRecord,
    id: string,
    expectedVersion: number,
  ) {
    return (await this.#recovery.writer("publication-cancel", () =>
      new DirectPublisher(this.ctx.storage, null).cancel(
        record,
        id,
        expectedVersion,
      ),
    ))
      ? { ok: true as const }
      : { ok: false as const, code: "publication_conflict" as const };
  }
  async alarm(): Promise<void> {
    // Native alarm retries are finite, while a qualified capture can remain
    // fenced until explicit completion. Preserve a future wake without admitting
    // publication work. Await persistence so failure still receives native retry.
    if (this.#recovery.isFenced()) {
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
      return;
    }
    // No await separates the open check from synchronous writer admission.
    return this.#recovery.writer("publication-alarm", () =>
      this.#publicationAlarm(),
    );
  }
  async #publicationAlarm(): Promise<void> {
    // A binding regression must not consume the only durable wake. Native
    // alarm retries are finite; keep accepted work recoverable after repair.
    const { CONTENT_DB, DRAFTS_DB } = this.env as DraftBindings;
    if (!CONTENT_DB || !DRAFTS_DB) {
      const pending = this.ctx.storage.sql
        .exec<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='direct_publication_intents'",
        )
        .toArray()[0];
      if (
        pending &&
        this.ctx.storage.sql
          .exec<{ id: string }>(
            "SELECT id FROM direct_publication_intents WHERE phase NOT IN ('live','cancelled') LIMIT 1",
          )
          .toArray()[0]
      )
        await this.ctx.storage.setAlarm(Date.now() + 60_000);
      return;
    }
    await this.#directPublisher().alarm();
  }
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.#recovery = new RecoveryCoordinator(ctx.storage);
    // Alarms and RPC construct the object without the Worker fetch wrapper.
    reportRuntimeContract(env, "durable_object");
  }

  async get(record: EditorialRecord): Promise<Draft | null> {
    return this.#drafts((store) => store.get(record));
  }

  /** Owner-only inventory. Draft source never enters a public content collection. */
  async listWritingDrafts(): Promise<Draft[]> {
    return this.#listDrafts("writing");
  }

  /** Owner-only inventory of private projects, including records absent from Git. */
  async listProjectDrafts(): Promise<Draft[]> {
    return this.#listDrafts("projects");
  }

  async listPageDrafts(): Promise<Draft[]> {
    return this.#listDrafts("pages");
  }

  /** Overview does not need source or field-level diffs over RPC. */
  async listDraftInventoryMetadata() {
    return (await this.#listDrafts()).map(inventoryDraftMetadata);
  }

  async #listDrafts(kind?: EditorialDirectory): Promise<Draft[]> {
    return this.#drafts((store) => store.list(kind));
  }

  async save(input: SaveDraft): Promise<SaveResult> {
    return this.#recovery.writer("save", () =>
      this.#drafts((store) => store.save(input)),
    );
  }

  /** Only the owner API supplies a freshly verified, explicitly compared base. */
  async rebase(input: SaveDraft): Promise<SaveResult> {
    return this.#recovery.writer("rebase", () =>
      this.#drafts((store) => store.save(input, true)),
    );
  }

  async history(record: EditorialRecord): Promise<Draft[]> {
    return (await this.historyPage(record)).history;
  }

  async historyPage(
    record: EditorialRecord,
    options: HistoryPageOptions = {},
  ): Promise<HistoryPage> {
    return this.#drafts((store) => store.historyPage(record, options));
  }

  async conflict(
    record: EditorialRecord,
    id: string,
  ): Promise<{ source: string; expectedRevision: number } | null> {
    return this.#drafts((store) => store.conflict(record, id));
  }

  async discard(
    record: EditorialRecord,
    expectedRevision: number,
  ): Promise<Draft> {
    return this.#recovery.writer("discard", async () => {
      // A publication that can still go live would publish a deleted draft.
      const latest = await this.latestDirectPublication(record);
      if (
        latest &&
        latest.action !== "unpublish" &&
        latest.publicationId === null &&
        latest.phase !== "cancelled" &&
        (!latest.blocked || latest.blocked === "publishing_disabled")
      )
        throw new Error("publication_in_progress");
      return this.#drafts((store) =>
        store.lifecycle(record, expectedRevision, true),
      );
    });
  }

  async restore(
    record: EditorialRecord,
    expectedRevision: number,
  ): Promise<Draft> {
    return this.#recovery.writer("restore", () =>
      this.#drafts((store) => store.lifecycle(record, expectedRevision, false)),
    );
  }
}
