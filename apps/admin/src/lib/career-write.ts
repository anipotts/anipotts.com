/**
 * The one change admin can ask ap-mini for: mark a tracker step done, or take
 * that back. Each request opens its own career:write credential, sends one
 * POST and drops it, so no page ever holds a credential that can write. The
 * step is named by its words; ap-mini finds the row and picks the cells.
 */
import {
  PRIVATE_READER_CAREER_WRITE_PATH,
  PRIVATE_READER_CAREER_WRITE_SCOPES,
} from "./generated/private-reader";
import { readBoundedBytes } from "./bounded-body";
import { readEditorialCsrf } from "./editorial-client";
import { createPrivateReaderSession } from "./private-reader-client";
import {
  PRIVATE_READER_ORIGIN,
  exactScope,
  privateReaderInit,
} from "./private-reader-fetch";

export type StepName = {
  company: string;
  role: string;
  action: string;
  due: string | null;
};

/** `changed`: the tracker no longer has that one row as it was shown.
 * `unconfirmed`: no usable answer, so it may or may not be written. Asking
 * again is safe: ap-mini repeats its first answer. */
export class CareerWriteError extends Error {
  constructor(readonly reason: "changed" | "unconfirmed") {
    super(`career_${reason}`);
    this.name = "CareerWriteError";
  }
}

const ISSUE_MS = 10_000;
/** Longer than ap-mini waits for its own job. */
const WRITE_MS = 50_000;
const UNDO_KEY = /^[0-9a-f]{32}$/;

async function send(path: string, body: object): Promise<string | null> {
  const session = createPrivateReaderSession({
    endpoint: PRIVATE_READER_CAREER_WRITE_PATH,
    fetch: (input, init) => {
      const deadline = AbortSignal.timeout(ISSUE_MS);
      return globalThis.fetch(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([init.signal, deadline])
          : deadline,
      });
    },
    csrf: () => readEditorialCsrf(AbortSignal.timeout(ISSUE_MS)),
  });
  try {
    await session.start();
    exactScope(session, PRIVATE_READER_CAREER_WRITE_SCOPES[0])();
    const bearer = session.bearer();
    if (!bearer) throw new CareerWriteError("unconfirmed");
    const init = privateReaderInit(bearer, AbortSignal.timeout(WRITE_MS));
    const response = await globalThis.fetch(PRIVATE_READER_ORIGIN + path, {
      ...init,
      method: "POST",
      headers: { ...init.headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 409) throw new CareerWriteError("changed");
    const bytes =
      response.ok &&
      response.body &&
      (await readBoundedBytes(response.body, 256));
    const reply = bytes && JSON.parse(new TextDecoder().decode(bytes));
    if (
      reply?.version !== "career_done_v1" ||
      !(reply.undo === null || UNDO_KEY.test(reply.undo))
    )
      throw new CareerWriteError("unconfirmed");
    return reply.undo;
  } catch (error) {
    throw error instanceof CareerWriteError
      ? error
      : new CareerWriteError("unconfirmed");
  } finally {
    session.logout();
  }
}

/** Marks the step done and returns the key that takes it back. */
export async function markStepDone({
  company,
  role,
  action,
  due,
}: StepName): Promise<string> {
  const key = await send("/v1/career/done", { company, role, action, due });
  if (key === null) throw new CareerWriteError("unconfirmed");
  return key;
}

export async function undoStepDone(key: string): Promise<void> {
  await send("/v1/career/undo", { undo: key });
}
