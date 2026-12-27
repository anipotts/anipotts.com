import type { DirectPublicationStatus } from "./editorial-publication-status";

export function verifiedPublication(
  job: DirectPublicationStatus | null,
): job is DirectPublicationStatus & { publicationId: string } {
  return Boolean(
    job &&
    job.phase === "live" &&
    job.publicationId &&
    job.verifiedAt != null &&
    !job.blocked &&
    !job.superseded,
  );
}

/**
 * Where a publication stands, named once so callers never re-read raw phases.
 *
 * - `none`: this record has no publication to show.
 * - `publishing`: the website has not changed yet. Another cannot start.
 * - `checking`: the website changed and is being verified.
 * - `live`: verified on the website.
 * - `unconfirmed`: finished without a verification that still holds.
 * - `stopped`: the owner stopped it.
 */
export type PublicationStage =
  "none" | "publishing" | "checking" | "live" | "unconfirmed" | "stopped";

export function publicationStage(
  job: DirectPublicationStatus | null,
): PublicationStage {
  if (!job) return "none";
  if (job.phase === "cancelled") return "stopped";
  if (job.phase === "live")
    return verifiedPublication(job) ? "live" : "unconfirmed";
  return job.publicationId ? "checking" : "publishing";
}

/** Only an unfinished publication can still change by itself. */
export const publicationUnfinished = (job: DirectPublicationStatus | null) =>
  ["publishing", "checking"].includes(publicationStage(job));

export type PublicationState = Readonly<{
  job: DirectPublicationStatus | null;
  /** The last read failed, so `job` may be out of date. */
  stale: boolean;
}>;

export const noPublication: PublicationState = { job: null, stale: false };

/** Publishing takes a few seconds, so it is read quickly at first and then
 * less and less often. */
const FIRST_POLL_MS = 1000;
const SLOWEST_POLL_MS = 8000;
/** A blocked publication waits for the owner, so it is read less often. */
const BLOCKED_POLL_MS = 30000;

/**
 * Owns the status of one record's publication and keeps it current. It polls
 * only while the publication is unfinished and the page is visible: hiding the
 * page stops the timer and the read in flight, and showing it again waits one
 * interval before reading.
 */
export class PublicationTracker {
  state = noPublication;
  private watching = false;
  private wait = FIRST_POLL_MS;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: AbortController | null = null;
  private waiting = new Set<() => void>();

  constructor(
    private read: (
      operationId: string,
      signal: AbortSignal,
    ) => Promise<DirectPublicationStatus | null>,
    private notify: (state: PublicationState) => void,
  ) {}

  /** Show a status the server just returned, or clear it with null. */
  show(job: DirectPublicationStatus | null) {
    const { job: shown } = this.state;
    if (job?.id !== shown?.id || job?.version !== shown?.version)
      this.wait = FIRST_POLL_MS;
    this.update({ job, stale: false });
    this.restart();
  }

  /** Resolves when this publication reached the website, stopped, or needs its
   * owner; null when neither happened in time. */
  arrived(
    id: string,
    patience: number,
  ): Promise<DirectPublicationStatus | null> {
    return new Promise((resolve) => {
      const finish = (job: DirectPublicationStatus | null) => {
        clearTimeout(timeout);
        this.waiting.delete(check);
        resolve(job);
      };
      const check = () => {
        const { job } = this.state;
        if (job?.id !== id) finish(null);
        else if (publicationStage(job) !== "publishing" || job.blocked)
          finish(job);
      };
      const timeout = setTimeout(() => finish(null), patience);
      this.waiting.add(check);
      check();
    });
  }

  /** An action's outcome is unknown, so the shown status may be out of date. */
  markStale() {
    if (this.state.job) this.update({ ...this.state, stale: true });
  }

  /** Poll until the returned function is called. */
  watch() {
    this.watching = true;
    const restart = () => this.restart();
    document.addEventListener("visibilitychange", restart);
    this.restart();
    return () => {
      this.watching = false;
      document.removeEventListener("visibilitychange", restart);
      this.halt();
    };
  }

  private update(state: PublicationState) {
    this.state = state;
    this.notify(state);
    for (const check of [...this.waiting]) check();
  }

  private halt() {
    clearTimeout(this.timer);
    this.active?.abort();
    this.active = null;
  }

  private restart() {
    this.halt();
    const { job } = this.state;
    if (
      !this.watching ||
      !job ||
      !publicationUnfinished(job) ||
      document.hidden
    )
      return;
    this.timer = setTimeout(
      () => void this.poll(job.id),
      job.blocked ? BLOCKED_POLL_MS : this.wait,
    );
  }

  private async poll(operationId: string) {
    const request = new AbortController();
    this.active = request;
    this.wait = Math.min(this.wait * 1.5, SLOWEST_POLL_MS);
    let job: DirectPublicationStatus | null = null;
    try {
      job = await this.read(operationId, request.signal);
    } catch {
      /* A failed read leaves the last status in place, marked stale. */
    }
    // Hidden, stopped, or replaced by a newer status while this was out.
    if (this.active !== request) return;
    if (job) return this.show(job);
    this.markStale();
    this.restart();
  }
}
