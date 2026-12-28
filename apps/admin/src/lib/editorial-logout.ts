/** Set to a new value by every sign-out. An open document that sees it change
 * locks. The names stay fixed: tabs from older releases read them too. */
export const logoutGenerationKey = "editorial-recovery:logout";
/** Present while a sign-out is unfinished, so any document can finish it. */
export const logoutIntentKey = "editorial-recovery:logout-intent";
const lifecycleLockName = "editorial-recovery:lifecycle";

/** Browser copies of drafts: text not saved yet (`lib/unsent-text.ts`), and
 * what releases before 2026-12-26 left behind. Sign-out removes them all. */
const copyPrefix = /^editorial-recovery:v[1-4]:/u;
const browserCopies = (storage: Storage) =>
  Object.keys(storage).filter((key) => copyPrefix.test(key));

/** A tab from an older release may hold this lock while it writes a copy, so
 * sign-out waits for it. Fails when the browser has no Web Locks. */
async function exclusively<T>(task: () => T): Promise<T> {
  return await navigator.locks.request(
    lifecycleLockName,
    { mode: "exclusive", signal: AbortSignal.timeout(2000) },
    task,
  );
}

/** Marks a sign-out as started. This does not end the Access session. */
export async function beginEditorialLogout(
  storage: Storage,
): Promise<string | null> {
  try {
    return await exclusively(() => {
      const attempt = crypto.randomUUID();
      storage.setItem(logoutIntentKey, attempt);
      if (storage.getItem(logoutIntentKey) !== attempt) return null;
      window.dispatchEvent(new Event(logoutIntentKey));
      return attempt;
    });
  } catch {
    return null;
  }
}

export async function finishEditorialLogout(
  storage: Storage,
  attempt: string,
  ready: () => boolean = () => true,
  terminal: () => void = () => {},
): Promise<boolean> {
  try {
    return await exclusively(() => {
      if (!ready() || storage.getItem(logoutIntentKey) !== attempt)
        return false;
      // Everything fallible except the terminal navigation happens before the
      // native removal. No promise boundary separates removal from navigation.
      window.dispatchEvent(new Event(logoutIntentKey));
      if (!ready() || storage.getItem(logoutIntentKey) !== attempt)
        return false;
      storage.removeItem(logoutIntentKey);
      try {
        terminal();
      } catch {
        // A failed navigation retains cleanup custody without replacing a retry.
        if (storage.getItem(logoutIntentKey) === null)
          storage.setItem(logoutIntentKey, attempt);
        return false;
      }
      return true;
    });
  } catch {
    return false;
  }
}

/** Locks every open document, then removes browser copies. Anything that
 * could not be removed reports an incomplete sign-out. Server drafts are
 * untouched. */
export async function clearEditorialBrowserState(
  storage: Storage,
): Promise<boolean> {
  try {
    const generation = crypto.randomUUID();
    storage.setItem(logoutGenerationKey, generation);
    if (storage.getItem(logoutGenerationKey) !== generation) return false;
    window.dispatchEvent(new Event(logoutGenerationKey));
    return await exclusively(() => {
      for (const key of browserCopies(storage)) storage.removeItem(key);
      return (
        storage.getItem(logoutGenerationKey) === generation &&
        browserCopies(storage).length === 0
      );
    });
  } catch {
    return false;
  }
}
