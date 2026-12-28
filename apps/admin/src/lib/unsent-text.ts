/** Text this browser holds until the server has it, so a closed page or an
 * ended session loses nothing. Signing out removes every copy. */
export const unsentTextPrefix = "editorial-recovery:v4:";
/** A copy nobody came back for is not kept forever. */
const KEPT_MS = 14 * 24 * 60 * 60 * 1000;

export type UnsentText = {
  source: string;
  /** The saved draft it was written on. */
  revision: number;
  at: number;
};

function read(value: string | null): UnsentText | null {
  try {
    const copy = JSON.parse(value ?? "null") as Partial<UnsentText> | null;
    return copy &&
      typeof copy.source === "string" &&
      Number.isSafeInteger(copy.revision) &&
      typeof copy.at === "number"
      ? (copy as UnsentText)
      : null;
  } catch {
    return null;
  }
}

/** The one copy of a record's unsent text in this browser. A browser that
 * refuses storage simply keeps none. */
export class UnsentTextCopy {
  private readonly key: string;
  private last: string | null = null;

  constructor(
    record: { kind: string; id: string },
    private readonly storage: () => Storage = () => window.localStorage,
  ) {
    this.key = `${unsentTextPrefix}${record.kind}:${record.id}`;
  }

  /** What was left here, after clearing out copies that are too old. */
  find(now = Date.now()): UnsentText | null {
    try {
      const storage = this.storage();
      for (const key of Object.keys(storage)) {
        if (!key.startsWith(unsentTextPrefix)) continue;
        const copy = read(storage.getItem(key));
        if (!copy || now - copy.at > KEPT_MS) storage.removeItem(key);
      }
      this.last = storage.getItem(this.key);
      return read(this.last);
    } catch {
      return null;
    }
  }

  /** Whether this browser now holds it. */
  keep(copy: Omit<UnsentText, "at">, now = Date.now()): boolean {
    try {
      const value = JSON.stringify({ ...copy, at: now });
      this.storage().setItem(this.key, value);
      this.last = value;
      return true;
    } catch {
      // The server save still runs.
      return false;
    }
  }

  /** Called once the text is stored. Another tab's newer copy stays. */
  forget() {
    if (this.last === null) return;
    try {
      const storage = this.storage();
      if (storage.getItem(this.key) === this.last) storage.removeItem(this.key);
      this.last = null;
    } catch {
      /* Signing out clears it. */
    }
  }
}
