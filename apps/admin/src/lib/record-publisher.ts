import type { EditorialRecord } from "@anipotts/content/editorial/record";
import type { SnapshotIssue } from "@anipotts/content/editorial/snapshot";
import { publicationSourceHash } from "@anipotts/content/editorial/publication-contract";
import type { DraftSession } from "./draft-session";
import type { HomeBase } from "./editorial-home-api";
import type { DirectPublicationStatus } from "./editorial-publication-status";
import {
  canUnpublish,
  sourceIsPublic,
  unpublishedSource,
} from "./editorial-visibility";
import {
  publicationIssueMessage,
  publicationIssues,
  publicationProblem,
} from "./publication-diagnostics";
import { publicationSource } from "./publication-source";
import {
  publicationStage,
  publicationUnfinished,
  type PublicationTracker,
} from "./publication-tracker";
import { savedDraft, type SavedDraft } from "./saved-draft";

/** Why publishing stopped, in words for the author. */
export class PublishError extends Error {
  constructor(
    message: string,
    /** What the button that tries again says; null when trying again cannot help. */
    readonly retry: string | null = "Try again",
    readonly issues: SnapshotIssue[] = [],
  ) {
    super(message);
  }
}

const refused = (code: unknown, found?: unknown) => {
  const { message, retry } = publicationProblem(code);
  const issues = publicationIssues(found);
  return new PublishError(
    issues[0] ? publicationIssueMessage(issues[0]) : message,
    retry ? "Try again" : null,
    issues,
  );
};

/** How long a publication may sit before its first step counts as stuck. */
const STUCK_MS = 60_000;
/** Longer than any normal publication, which takes a few seconds. */
const PATIENCE_MS = 45_000;

/** Whether this publication waits for a person instead of finishing itself. */
export const publicationStuck = (
  job: DirectPublicationStatus | null,
  now = Date.now(),
): job is DirectPublicationStatus =>
  job !== null &&
  publicationUnfinished(job) &&
  (Boolean(job.blocked) || (job.canCancel && now - job.dueAt > STUCK_MS));

type Answer = {
  publication?: DirectPublicationStatus | null;
  error?: unknown;
  issues?: unknown;
  ok?: boolean;
};

type Editor = {
  record: EditorialRecord;
  session: Pick<
    DraftSession,
    "current" | "edit" | "ensureDraft" | "checkpoint"
  >;
  tracker: Pick<PublicationTracker, "state" | "show" | "arrived">;
  post: (action: string, body: unknown) => Promise<Answer>;
  readBase: () => Promise<HomeBase>;
  showBase: (base: HomeBase) => void;
  readPublication: (id: string) => Promise<DirectPublicationStatus | null>;
};

/**
 * Takes one record on and off the website. Each call saves, clears whatever an
 * earlier attempt left behind, sends one request and waits for the website to
 * change, so the editor only has to show "working" and "done".
 */
export class RecordPublisher {
  /** The live version this text was written against. Publishing over any other
   * one asks first. */
  known: string | null = null;
  /** The same request keeps its identity, so a lost answer never runs twice. */
  private request: { id: string; key: string } | null = null;

  constructor(private editor: Editor) {}

  /** Resolves once the text on screen is on the website. */
  async publish(): Promise<void> {
    const { record, session, readBase, showBase, tracker } = this.editor;
    const earlier = await this.finishEarlier();
    session.edit((source) => publicationSource(record, source));
    let draft = await this.saved();
    if (
      earlier?.publicationId &&
      earlier.revision === draft.revision &&
      earlier.action !== "unpublish"
    )
      return;
    if (
      publicationStage(earlier) === "stopped" &&
      earlier?.revision === draft.revision
    ) {
      // A stopped publication used up its revision.
      await session.checkpoint();
      draft = await this.saved();
    }
    const base = await readBase().catch(() => {
      throw refused("reader_not_ready");
    });
    showBase(base);
    if (
      base.publicationId !== this.known &&
      base.publicationId !== tracker.state.job?.publicationId
    ) {
      this.known = base.publicationId;
      throw new PublishError(
        "The live page changed since you opened this. Publishing now replaces it with your version.",
        "Replace it",
      );
    }
    if (base.publicationId && base.source === draft.source) return;
    await this.run("publish", base, draft.revision, draft.source, {
      discloseSource: true,
    });
  }

  /** Resolves once the record is off the website. */
  async unpublish(): Promise<void> {
    const { record, session, readBase, showBase } = this.editor;
    if (!canUnpublish(record)) throw refused("unpublish_unsupported");
    await this.finishEarlier();
    const base = await readBase().catch(() => {
      throw refused("reader_not_ready");
    });
    showBase(base);
    if (!base.publicationId || !sourceIsPublic(record, base.source)) return;
    await this.run(
      "unpublish",
      base,
      session.current?.revision ?? 0,
      unpublishedSource(record, base.source),
    );
  }

  /** Resolves once everything on screen is stored; throws when it is not. */
  async saved(): Promise<SavedDraft> {
    const { session } = this.editor;
    // Typing may go on while a save is out, so look again a few times.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await session.ensureDraft();
      const draft = savedDraft(session.current);
      if (draft) return draft;
      if (session.current?.saveFailed || session.current?.conflict) break;
    }
    throw new PublishError("Your latest edits aren’t saved yet.");
  }

  /** An earlier publication either finishes or steps aside, so a new one is
   * never refused because of it. Returns what became of it. */
  private async finishEarlier(): Promise<DirectPublicationStatus | null> {
    const { tracker, post, readPublication } = this.editor;
    const job = tracker.state.job;
    if (!publicationUnfinished(job) || !job) return job;
    if (publicationStuck(job)) {
      const action = job.canCancel ? "cancel-publication" : "retry-publication";
      const answer = await post(action, {
        expectedRevision: Math.max(1, job.revision),
        operationId: job.id,
        expectedVersion: job.version,
      }).catch(() => null);
      const status =
        answer?.publication ??
        (await readPublication(job.id).catch(() => null));
      if (!status) throw refused(undefined);
      tracker.show(status);
      if (publicationStage(status) === "stopped") return status;
    }
    // Once the website changed, a newer publication may start.
    if (job.publicationId && !job.blocked) return job;
    return this.arrive(job.id);
  }

  private async arrive(id: string): Promise<DirectPublicationStatus> {
    const job = await this.editor.tracker.arrived(id, PATIENCE_MS);
    if (!job)
      throw new PublishError(
        "This is taking longer than usual. It finishes by itself.",
        "Check again",
      );
    if (!job.publicationId) throw refused(job.blocked, job.issues);
    return job;
  }

  private async run(
    action: "publish" | "unpublish",
    base: HomeBase,
    revision: number,
    source: string,
    extra: object = {},
  ) {
    const { post, readPublication, tracker } = this.editor;
    const key = [
      action,
      revision,
      base.publicationId,
      base.sourceSha256,
    ].join();
    if (this.request?.key !== key)
      this.request = { id: crypto.randomUUID(), key };
    const { id } = this.request;
    const answer: Answer = await post(action, {
      ...extra,
      expectedRevision: revision,
      operationId: id,
      reviewedSourceSha256: await publicationSourceHash(source),
      expectedBaselineSha256: await publicationSourceHash(base.source),
      expectedPublicationId: base.publicationId,
    }).catch(async () => {
      // The answer was lost, not necessarily the request.
      const publication = await readPublication(id).catch(() => null);
      if (!publication) throw refused(undefined);
      return { publication };
    });
    if (answer.publication) tracker.show(answer.publication);
    if (answer.error || !answer.publication) {
      this.request = null;
      throw refused(answer.error, answer.issues);
    }
    const job = await this.arrive(id);
    this.known = job.publicationId;
    this.request = null;
  }
}
