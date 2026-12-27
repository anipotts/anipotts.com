import { beforeEach, expect, it, vi } from "vitest";
import { parseEditorialSource } from "@anipotts/content/editorial/source";
import type { HomeBase } from "./editorial-home-api";
import type { DirectPublicationStatus } from "./editorial-publication-status";
import type { SaveState } from "./home-autosave";
import {
  publicationStuck,
  PublishError,
  RecordPublisher,
} from "./record-publisher";

type Job = DirectPublicationStatus;
const article = (title: string, status = "published") =>
  `---\ntitle: ${title}\nsummary: context\nstatus: ${status}\npublished_at: 2026-01-01\n---\nbody\n`;
const job = (change: Partial<Job> = {}) =>
  ({
    id: "earlier",
    action: "publish",
    phase: "validate",
    revision: 1,
    version: 1,
    dueAt: Date.now(),
    blocked: null,
    canCancel: true,
    publicationId: null,
    ...change,
  }) as Job;

let base: HomeBase;
let state: SaveState;
let shown: Job | null;
let posts: { action: string; body: any }[];
let answer: (action: string, body: any) => any;
let arrived: (id: string) => Job | null;
let recorded: Job | null;
let publisher: RecordPublisher;

function editor(record: any = { kind: "writing", id: "example" }) {
  const session = {
    get current() {
      return state;
    },
    edit(change: any) {
      const source = typeof change === "string" ? change : change(state.source);
      if (source !== state.source)
        state = { ...state, source, status: "unsaved" };
    },
    async ensureDraft() {
      if (state.status === "unsaved")
        state = { ...state, status: "saved", revision: state.revision + 1 };
    },
    async checkpoint() {
      state = { ...state, revision: state.revision + 1 };
    },
  };
  return new RecordPublisher({
    record,
    session,
    tracker: {
      get state() {
        return { job: shown, stale: false };
      },
      show: (next) => void (shown = next),
      arrived: async (id) => (shown = arrived(id)),
    },
    post: async (action, body: any) => {
      posts.push({ action, body });
      return answer(action, body);
    },
    readBase: async () => base,
    showBase: (next) => void (base = next),
    readPublication: async () => recorded,
  });
}
const sent = (action: string) => posts.filter((post) => post.action === action);
const failure = (work: Promise<void>) =>
  work.then(
    () => expect.unreachable("it should have stopped"),
    (error: PublishError) => error,
  );

beforeEach(() => {
  base = {
    source: article("Old"),
    publicationId: "live-1",
    sourceSha256: "a".repeat(64),
    inventoryVersion: 0,
  } as HomeBase;
  state = {
    source: article("New"),
    revision: 2,
    status: "saved",
    conflict: null,
  };
  shown = null;
  recorded = null;
  posts = [];
  answer = (_, body) => ({ publication: job({ id: body.operationId }) });
  arrived = (id) => job({ id, phase: "verify", publicationId: "live-2" });
  publisher = editor();
  publisher.known = "live-1";
});

it("saves what is on screen, sends it once and remembers the new version", async () => {
  state = { ...state, source: article("New", "draft") };
  await publisher.publish();
  expect(sent("publish")).toHaveLength(1);
  expect(sent("publish")[0]!.body).toMatchObject({
    expectedRevision: 3,
    expectedPublicationId: "live-1",
  });
  expect(parseEditorialSource(state.source).data).toMatchObject({
    status: "published",
  });
  expect(publisher.known).toBe("live-2");
});

it("sends nothing when the website already has this text", async () => {
  base = { ...base, source: state.source };
  await publisher.publish();
  expect(posts).toEqual([]);
});

it("does not publish text the server has not saved", async () => {
  state = { ...state, status: "unsaved", saveFailed: true, revision: 0 };
  const stopped = editor();
  // The save goes out and fails again.
  const error = await failure(
    (async () => {
      const original = state;
      const work = stopped.publish();
      state = original;
      await work;
    })(),
  );
  expect(error.message).toBe("Your latest edits aren’t saved yet.");
  expect(posts).toEqual([]);
});

it("asks once before replacing a version it has not seen", async () => {
  base = { ...base, publicationId: "someone-else" };
  const error = await failure(publisher.publish());
  expect(error.retry).toBe("Replace it");
  expect(posts).toEqual([]);
  await publisher.publish();
  expect(sent("publish")).toHaveLength(1);
});

it("keeps one identity for a request whose answer was lost", async () => {
  answer = () => Promise.reject(new Error("lost"));
  expect((await failure(publisher.publish())).retry).toBe("Try again");
  answer = (_, body) => ({ publication: job({ id: body.operationId }) });
  await publisher.publish();
  const [first, second] = sent("publish");
  expect(second!.body.operationId).toBe(first!.body.operationId);
});

it("finds a request that arrived although its answer did not", async () => {
  answer = () => Promise.reject(new Error("lost"));
  recorded = job({ id: "recorded" });
  await publisher.publish();
  expect(sent("publish")).toHaveLength(1);
});

it("says what is wrong in words, and offers no retry that cannot help", async () => {
  answer = () => ({ error: "media_missing" });
  const missing = await failure(publisher.publish());
  expect(missing).toMatchObject({ retry: null });
  expect(missing.message).toContain("Add it again");
  answer = () => ({
    error: "invalid_snapshot",
    issues: [
      {
        code: "featured_writing_unavailable",
        field: "sections",
        record: { kind: "page", id: "home" },
      },
    ],
  });
  const issue = await failure(publisher.publish());
  expect(issue.message).toContain("Remove it there first");
  expect(issue.issues).toHaveLength(1);
});

it("lets a slow publication finish, and says so", async () => {
  arrived = () => null;
  expect(await failure(publisher.publish())).toMatchObject({
    retry: "Check again",
  });
});

it("clears a stuck publication out of the way", async () => {
  shown = job({ blocked: "publication_base_changed" });
  answer = (action, body) => ({
    publication: job(
      action === "cancel-publication"
        ? { phase: "cancelled", version: 2 }
        : { id: body.operationId },
    ),
  });
  await publisher.publish();
  expect(posts.map((post) => post.action)).toEqual([
    "cancel-publication",
    "publish",
  ]);
});

it("gives a stopped publication's text a new revision", async () => {
  shown = job({ phase: "cancelled", revision: 2 });
  await publisher.publish();
  expect(sent("publish")[0]!.body.expectedRevision).toBe(3);
});

it("is done when an earlier publication of this text lands", async () => {
  shown = job({ revision: 2 });
  arrived = (id) => {
    base = { ...base, source: state.source, publicationId: "live-2" };
    return job({ id, revision: 2, publicationId: "live-2" });
  };
  await publisher.publish();
  expect(posts).toEqual([]);
});

it("asks before replacing what went live after an earlier publication", async () => {
  shown = job({ revision: 2 });
  arrived = (id) => job({ id, revision: 2, publicationId: "live-2" });
  base = { ...base, publicationId: "live-3" };
  expect((await failure(publisher.publish())).retry).toBe("Replace it");
  expect(posts).toEqual([]);
});

it("takes a page down from its live text, never the private draft", async () => {
  await publisher.unpublish();
  const [post] = sent("unpublish");
  expect(post!.body).toMatchObject({ expectedPublicationId: "live-1" });
  expect(post!.body).not.toHaveProperty("discloseSource");
  expect(state.source).toBe(article("New"));
  posts = [];
  base = { ...base, source: article("Old", "draft") };
  await publisher.unpublish();
  expect(posts).toEqual([]);
  await expect(
    editor({ kind: "page", id: "home" }).unpublish(),
  ).rejects.toThrow("Pages stay on the website.");
});

it("calls a publication stuck only when it needs a person", () => {
  const now = Date.now();
  expect(publicationStuck(null)).toBe(false);
  expect(publicationStuck(job(), now)).toBe(false);
  expect(publicationStuck(job({ blocked: "media_missing" }), now)).toBe(true);
  expect(publicationStuck(job({ dueAt: now - 61_000 }), now)).toBe(true);
  expect(
    publicationStuck(
      job({ phase: "live", publicationId: "x", verifiedAt: 1, blocked: "y" }),
      now,
    ),
  ).toBe(false);
});
