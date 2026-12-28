import type { Draft } from "../editorial/draft-store";
import {
  HomeAutosave,
  saveNeedsComparison,
  saveRefused,
  type SaveState,
} from "./home-autosave";
import { SaveScheduler } from "./save-scheduler";
import type { UnsentTextCopy } from "./unsent-text";

type Copy = Pick<UnsentTextCopy, "keep" | "forget">;
type Send = ConstructorParameters<typeof HomeAutosave>[2];

/** The saved draft beside edits whose last save could not be confirmed. */
export type DraftComparison = Readonly<
  | { status: "none" | "loading" | "load-failed" }
  /** `draft` is null when the server has no saved draft. */
  | { status: "ready"; draft: Draft | null }
>;

/** Whether the saved draft, or the fact that there is none, is known. */
export const comparisonLoaded = (
  comparison: DraftComparison,
): comparison is Extract<DraftComparison, { draft: Draft | null }> =>
  comparison.status === "ready";

export type DraftSessionState = Readonly<{
  /** Null until a draft opens, and after an explicit sign out. */
  save: SaveState | null;
  /** A text field holds typing it has not handed over yet. */
  buffered: boolean;
  /** Changes when the text is replaced, so fields drop what they held. */
  replacement: number;
  comparison: DraftComparison;
}>;

const noComparison: DraftComparison = { status: "none" };

export const closedDraft: DraftSessionState = {
  save: null,
  buffered: false,
  replacement: 0,
  comparison: noComparison,
};

/** Matches a React ref, so a field can register how to hand over its text. */
type Buffer = { current: (() => void) | null };

/** How long to wait before trying a save that got no answer again. */
const RETRY_MS = [3_000, 10_000, 30_000];
/** How often typing is copied in the browser, ahead of the save itself. */
const COPY_MS = 400;

/**
 * Owns one record's editable draft: the text, when it is saved, what a failed
 * save needs, and whether leaving would lose anything. It knows nothing about
 * the form. HomeAutosave decides how a single save is sent and retried.
 */
export class DraftSession {
  state = closedDraft;
  readonly buffers: Record<"title" | "subtitle" | "body", Buffer> = {
    title: { current: null },
    subtitle: { current: null },
    body: { current: null },
  };
  /** Rises with each keystroke, so a slow step can tell typing continued. */
  typing = 0;
  private autosave: HomeAutosave | null = null;
  private discarded = false;
  private attached = false;
  /** Unsaved text kept for download after the session ended. */
  private held = false;
  private comparisonRequest = 0;
  private scheduler = new SaveScheduler(() => {
    if (this.state.buffered || this.current?.status === "unsaved")
      void this.save();
  });

  private copy: Copy | null = null;
  private copying = false;
  private copyTimer: ReturnType<typeof setTimeout> | undefined;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private notify: (state: DraftSessionState) => void) {}

  /** The latest text and save evidence, or null while no draft is open. */
  get current(): SaveState | null {
    return this.autosave?.state ?? null;
  }

  /** Save in the background until the returned function is called. */
  attach() {
    this.attached = true;
    // Phones drop a hidden page without warning, so its text goes out first.
    // Coming back, or back online, retries what could not be sent.
    const visibility = () => {
      if (!document.hidden) return this.retryNow();
      this.copyNow();
      this.sendNow();
    };
    const online = () => this.retryNow();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", online);
    return () => {
      this.attached = false;
      this.scheduler.dispose();
      clearTimeout(this.retryTimer);
      this.copyNow();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", online);
    };
  }

  open(
    draft: { source: string; revision: number; discarded: boolean },
    send: Send,
    copy: Copy | null = null,
  ) {
    this.discarded = draft.discarded;
    this.copy = copy;
    this.autosave = new HomeAutosave(
      draft.source,
      draft.revision,
      send,
      (save) => {
        const typed = save.source !== this.state.save?.source;
        this.update({ save });
        this.planRetry(save);
        if (typed) this.planCopy();
        else if (save.status === "saved" && !this.state.buffered)
          this.copy?.forget();
        if (typed && save.status === "unsaved" && !this.copying)
          this.schedule();
      },
    );
    this.update({ save: this.autosave.state });
  }

  /**
   * End editing. An expired session keeps the text on screen for download;
   * signing out drops it. Either way later saves and edits do nothing.
   */
  close({ keepText }: { keepText: boolean }) {
    if (this.autosave) {
      if (keepText) {
        this.handOver();
        this.copyNow();
      }
      this.held = keepText && this.current?.status !== "saved";
    } else if (!keepText) this.held = false;
    this.scheduler.dispose();
    clearTimeout(this.retryTimer);
    clearTimeout(this.copyTimer);
    if (!keepText) this.copy?.forget();
    this.copy = null;
    this.autosave?.dispose();
    this.autosave = null;
    for (const buffer of Object.values(this.buffers)) buffer.current = null;
    this.comparisonRequest += 1;
    this.update({
      ...(keepText ? {} : { save: null }),
      buffered: false,
      comparison: noComparison,
    });
  }

  edit(change: string | ((source: string) => string)) {
    if (!this.autosave) return;
    this.autosave.edit(
      typeof change === "string" ? change : change(this.autosave.state.source),
    );
  }

  /** A field holds new typing. It is handed over before the next save. */
  typed() {
    if (!this.autosave) return;
    this.typing += 1;
    this.update({ buffered: true });
    this.schedule();
    this.planCopy();
  }

  /** Take whatever the fields are holding. */
  handOver() {
    this.drain();
    this.update({ buffered: false });
  }

  /** Call before replacing the text, so no field can put its old text back. */
  replaceBuffers() {
    this.drain();
    this.update({ buffered: false, replacement: this.state.replacement + 1 });
  }

  async save() {
    this.handOver();
    await this.opened().flush();
  }

  /** Store a revision even when nothing was typed, as a preview needs one. */
  async ensureDraft() {
    this.handOver();
    await this.opened().ensureDraft();
  }

  /** Store identical text as a new revision. */
  async checkpoint() {
    await this.opened().checkpoint();
  }

  /** The owner chose between this text and a saved draft. */
  resolve(saved: Draft | null, keepMine: boolean) {
    this.opened().resolve(saved, keepMine);
    if (saved && saved.discardedAt === null) this.discarded = false;
    this.update({ comparison: noComparison });
  }

  /** Whether closing the tab now would lose text. */
  wouldLoseText() {
    // Fields stay marked as holding text: this only asks, it does not save.
    this.drain();
    return (
      this.held ||
      this.state.buffered ||
      (this.current !== null && this.current.status !== "saved")
    );
  }

  /** Load the saved draft beside edits that a failed save left unconfirmed. */
  async compare(
    read: () => Promise<Draft | null>,
    stillShown: () => boolean = () => true,
  ) {
    // Take typing locally; never resend an operation that cannot be confirmed.
    this.handOver();
    const request = ++this.comparisonRequest;
    const isCurrent = this.comparisonGuard(stillShown);
    this.update({ comparison: { status: "loading" } });
    let comparison: DraftComparison;
    try {
      comparison = { status: "ready", draft: await read() };
    } catch {
      comparison = { status: "load-failed" };
    }
    if (request !== this.comparisonRequest) return;
    this.update({ comparison: isCurrent() ? comparison : noComparison });
  }

  private planCopy() {
    if (!this.copy || this.discarded) return;
    this.copyTimer ??= setTimeout(() => this.copyNow(), COPY_MS);
  }

  /** Put everything the server may not have in the browser. */
  private copyNow() {
    clearTimeout(this.copyTimer);
    this.copyTimer = undefined;
    if (!this.copy || this.discarded) return;
    // Looking at the text is not typing, so the save keeps its own time.
    this.copying = true;
    this.drain();
    this.copying = false;
    const { current } = this;
    if (!current) return;
    // Undone back to what is stored: an older copy would bring the edit back.
    if (current.status === "saved") return this.copy.forget();
    this.copy.keep({
      source: current.source,
      revision: current.revision,
    });
  }

  private sendNow() {
    if (this.discarded) return;
    if (this.state.buffered || this.current?.status === "unsaved")
      void this.save();
  }

  /** Only a save that got no answer is worth sending again by itself. */
  private canRetry(save: SaveState | null) {
    return Boolean(
      this.attached &&
      save?.saveFailed &&
      !saveRefused(save.saveFailureCode) &&
      !saveNeedsComparison(save.saveFailureCode),
    );
  }

  private retryNow() {
    if (!this.canRetry(this.current)) return;
    this.retries = 0;
    void this.save();
  }

  private planRetry(save: SaveState) {
    clearTimeout(this.retryTimer);
    if (save.status === "saved") this.retries = 0;
    if (!this.canRetry(save) || this.retries >= RETRY_MS.length) return;
    this.retryTimer = setTimeout(() => {
      this.retries += 1;
      if (this.canRetry(this.current)) void this.save();
    }, RETRY_MS[this.retries]);
  }

  private comparisonGuard(stillShown: () => boolean) {
    const request = this.comparisonRequest;
    return () =>
      request === this.comparisonRequest &&
      stillShown() &&
      saveNeedsComparison(this.current?.saveFailureCode);
  }

  private opened() {
    if (!this.autosave) throw new Error("No draft is open");
    return this.autosave;
  }

  private drain() {
    for (const buffer of Object.values(this.buffers)) buffer.current?.();
  }

  private schedule() {
    if (this.attached && !this.discarded) this.scheduler.changed();
  }

  private update(change: Partial<DraftSessionState>) {
    const next = { ...this.state, ...change };
    // Typing reports itself on every keystroke; the form need not redraw.
    const keys = Object.keys(change) as (keyof DraftSessionState)[];
    if (keys.every((key) => next[key] === this.state[key])) return;
    this.state = next;
    this.notify(this.state);
  }
}
