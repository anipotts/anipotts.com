import { useSyncExternalStore } from "react";

/** One switch for the whole admin: hide private content while someone else can
 * see the screen. Signing in is what protects it, so it is off until asked
 * for. The choice, and nothing else, is kept, so that a reload or another tab
 * does not bring private content back in the middle of a call. */
const KEY = "admin:hide-private";
const listeners = new Set<() => void>();
let hidden: boolean | undefined;

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

const current = () => (hidden ??= read());
const announce = () => listeners.forEach((listener) => listener());

function onStorage(event: StorageEvent) {
  if (event.key !== KEY && event.key !== null) return;
  hidden = event.key === KEY && event.newValue === "1";
  announce();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("storage", onStorage);
    // Nothing hears other tabs now, so the next reader asks storage again.
    hidden = undefined;
  };
}

export function setHidePrivate(next: boolean) {
  hidden = next;
  try {
    if (next) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* Without storage the choice lasts until the page is left. */
  }
  announce();
}

export function useHidePrivate(): boolean {
  return useSyncExternalStore(subscribe, current, () => false);
}
