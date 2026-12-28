import {
  RESUME_LIVE_KEY,
  isResumeCode,
  newResumeCode,
  readLiveResume,
  type LiveResume,
} from "@anipotts/content/resume/link";
import { resumeFileName, resumePdf } from "@anipotts/content/resume/pdf";
import {
  RESUME_TEXT_LIMIT,
  parseResume,
  resumeProblems,
} from "@anipotts/content/resume/text";
import { adminMutationOrigin } from "./admin-request-origin";
import {
  checkEditorialMutation,
  privateJson,
  readEditorialJson,
} from "./editorial-security";
import type { ResumeAction, ResumeState } from "./resume-state";

export const RESUME_DRAFT_KEY = "resume/draft.json";

/** The part of an R2 bucket this uses. */
export type ResumeBucket = {
  get(
    key: string,
  ): Promise<{ etag: string; json<T = unknown>(): Promise<T> } | null>;
  /** Answers null when `onlyIf` names a copy that is no longer there. */
  put(
    key: string,
    value: string,
    options: {
      httpMetadata: { contentType: string };
      onlyIf?: { etagMatches: string };
    },
  ): Promise<{ etag: string } | null>;
  delete(key: string): Promise<void>;
};
export type ResumeStores = {
  /** Private: only Admin can read it. */
  drafts: ResumeBucket;
  /** What the website reads. It holds the resume only while it is live. */
  published: ResumeBucket;
  /** The publishing switch. Off still saves, and still takes the page down. */
  publishing: boolean;
};

type Draft = { version: 1; code: string; text: string; savedAt: string };
type SavedDraft = { draft: Draft; etag: string };

async function readDraft(drafts: ResumeBucket): Promise<SavedDraft | null> {
  const object = await drafts.get(RESUME_DRAFT_KEY);
  if (!object) return null;
  const draft = await object.json<Draft>();
  // Never treat words it can't read as no words: a save would replace them.
  if (
    draft.version !== 1 ||
    !isResumeCode(draft.code) ||
    typeof draft.text !== "string"
  )
    throw new Error("resume_draft_unreadable");
  return { draft, etag: object.etag };
}

async function readLive(published: ResumeBucket): Promise<LiveResume | null> {
  const object = await published.get(RESUME_LIVE_KEY);
  return object && readLiveResume(await object.json());
}

const json = { httpMetadata: { contentType: "application/json" } };

/** Saves over exactly the copy `from` names, or answers null when another
 * window saved first. */
async function writeDraft(
  drafts: ResumeBucket,
  from: string | null,
  draft: Draft,
): Promise<SavedDraft | null> {
  const object = await drafts.put(RESUME_DRAFT_KEY, JSON.stringify(draft), {
    ...json,
    ...(from ? { onlyIf: { etagMatches: from } } : {}),
  });
  return object ? { draft, etag: object.etag } : null;
}

const writeLive = (published: ResumeBucket, code: string, text: string) => {
  const live: LiveResume = {
    version: 1,
    code,
    text,
    updatedAt: new Date().toISOString(),
  };
  return published.put(RESUME_LIVE_KEY, JSON.stringify(live), json);
};

async function resumeState(
  stores: ResumeStores,
  saved: SavedDraft | null,
): Promise<ResumeState> {
  const live = await readLive(stores.published);
  return {
    text: saved?.draft.text ?? "",
    etag: saved?.etag ?? null,
    live: live && {
      code: live.code,
      isCurrent: live.text === saved?.draft.text,
    },
  };
}

type Body = { action: ResumeAction; text: string; etag: string | null };

function readBody(value: unknown): Body | null {
  if (!value || typeof value !== "object") return null;
  const { action, text, etag } = value as Partial<Body>;
  return ["save", "publish", "take-down", "new-link"].includes(action ?? "") &&
    typeof text === "string" &&
    text.length <= RESUME_TEXT_LIMIT &&
    (etag === null || typeof etag === "string")
    ? { action: action!, text, etag }
    : null;
}

/** The resume's one endpoint. The editorial middleware has verified the owner
 * before this runs. */
export async function resumeApi(
  request: Request,
  stores: ResumeStores,
): Promise<Response> {
  if (request.method === "GET") {
    const saved = await readDraft(stores.drafts);
    if (!new URL(request.url).searchParams.has("pdf"))
      return privateJson(await resumeState(stores, saved));
    const resume = parseResume(saved?.draft.text ?? "");
    const headers = new Headers(privateJson(null).headers);
    headers.set("Content-Type", "application/pdf");
    headers.set(
      "Content-Disposition",
      `inline; filename="${resumeFileName(resume)}"`,
    );
    return new Response(resumePdf(resume), { headers });
  }
  if (request.method !== "POST")
    return privateJson({ error: "method_not_allowed" }, 405);
  const rejection = checkEditorialMutation(
    request,
    adminMutationOrigin(request),
  );
  if (rejection) return privateJson({ error: rejection }, 403);
  const body = readBody(
    await readEditorialJson(request, RESUME_TEXT_LIMIT * 6 + 1024).catch(
      () => null,
    ),
  );
  if (!body) return privateJson({ error: "invalid_resume" }, 400);

  // Taking the page down never waits on the words, a conflict or the switch.
  if (body.action === "take-down")
    await stores.published.delete(RESUME_LIVE_KEY);
  const saved = await readDraft(stores.drafts);
  if (body.action === "take-down")
    return privateJson(await resumeState(stores, saved));
  if ((saved?.etag ?? null) !== body.etag)
    return privateJson({ error: "changed_elsewhere" }, 409);
  if (body.action === "publish") {
    if (!stores.publishing)
      return privateJson({ error: "publishing_off" }, 503);
    const problems = resumeProblems(body.text);
    if (problems.length)
      return privateJson({ error: "not_ready", problems }, 422);
  }
  const code =
    saved && body.action !== "new-link" ? saved.draft.code : newResumeCode();
  let next: SavedDraft | null = saved;
  if (!saved || saved.draft.text !== body.text || saved.draft.code !== code) {
    next = await writeDraft(stores.drafts, body.etag, {
      version: 1,
      code,
      text: body.text,
      savedAt: new Date().toISOString(),
    });
    if (!next) return privateJson({ error: "changed_elsewhere" }, 409);
  }
  if (body.action === "publish")
    await writeLive(stores.published, code, body.text);
  if (body.action === "new-link") {
    // The page keeps the words people see now; only its address moves.
    const live = await readLive(stores.published);
    if (live) await writeLive(stores.published, code, live.text);
  }
  return privateJson(await resumeState(stores, next));
}
