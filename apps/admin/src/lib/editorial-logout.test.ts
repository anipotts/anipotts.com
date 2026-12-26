import { afterEach, expect, it, vi } from "vitest";
import {
  beginEditorialLogout,
  clearEditorialBrowserState,
  finishEditorialLogout,
  logoutGenerationKey,
  logoutIntentKey,
} from "./editorial-logout";

const lifecycleLock = "editorial-recovery:lifecycle";
const oldCopy = "editorial-recovery:v1:synthetic";

function storage() {
  const values: Record<string, string> = {};
  return new Proxy(values, {
    get(target, key) {
      if (key === "getItem") return (name: string) => target[name] ?? null;
      if (key === "setItem")
        return (name: string, value: string) => {
          target[name] = value;
        };
      if (key === "removeItem")
        return (name: string) => {
          delete target[name];
        };
      return target[String(key)];
    },
  }) as unknown as Storage;
}
afterEach(() => vi.unstubAllGlobals());
it("clears only old browser copies and signals logout to this tab and other tabs", async () => {
  installLocks();
  const local = storage();
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  local.setItem(oldCopy, "private");
  local.setItem("theme", "dark");
  expect(await clearEditorialBrowserState(local)).toBe(true);
  expect(
    Object.keys(local).filter((key) =>
      key.startsWith("editorial-recovery:v1:"),
    ),
  ).toEqual([]);
  expect(local.getItem("theme")).toBe("dark");
  expect(local.getItem(logoutGenerationKey)).toBeTruthy();
  expect(dispatchEvent).toHaveBeenCalledOnce();
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
/** Faithful shared/exclusive admission, FIFO with abortable pending requests. */
function installLocks() {
  type Pending = {
    shared: boolean;
    run: () => void;
    abort: () => void;
    signal?: AbortSignal;
  };
  const queues = new Map<
    string,
    { active: number; exclusive: boolean; pending: Pending[] }
  >();
  const names: string[] = [];
  const request = (name: string, options: LockOptions, task: () => unknown) => {
    names.push(name);
    let queue = queues.get(name);
    if (!queue) {
      queue = { active: 0, exclusive: false, pending: [] };
      queues.set(name, queue);
    }
    const state = queue;
    const pump = () => {
      while (!state.exclusive && state.pending.length) {
        const next = state.pending[0];
        if (!next.shared && state.active) return;
        state.pending.shift();
        next.signal?.removeEventListener("abort", next.abort);
        if (next.signal?.aborted) {
          next.abort();
          continue;
        }
        state.active++;
        state.exclusive = !next.shared;
        next.run();
      }
    };
    return new Promise((resolve, reject) => {
      const entry: Pending = {
        shared: options.mode === "shared",
        signal: options.signal ?? undefined,
        abort: () => {
          const index = state.pending.indexOf(entry);
          if (index >= 0) state.pending.splice(index, 1);
          reject(options.signal?.reason);
          pump();
        },
        run: () => {
          Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(() => {
              state.active--;
              if (!entry.shared) state.exclusive = false;
              pump();
            });
        },
      };
      state.pending.push(entry);
      options.signal?.addEventListener("abort", entry.abort, { once: true });
      pump();
    });
  };
  vi.stubGlobal("navigator", { locks: { request } });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  return names;
}

it("waits for a tab from an older release to finish writing, then removes its copy", async () => {
  installLocks();
  const local = storage();
  const entered = deferred(),
    release = deferred();
  const writer = navigator.locks.request(
    lifecycleLock,
    { mode: "shared" },
    async () => {
      entered.resolve();
      await release.promise;
      local.setItem("editorial-recovery:v3:synthetic", "late encrypted copy");
    },
  );
  await entered.promise;
  let complete = false;
  const clearing = clearEditorialBrowserState(local).then((value) => {
    complete = true;
    return value;
  });
  await Promise.resolve();
  expect(complete).toBe(false);
  release.resolve();
  await writer;
  expect(await clearing).toBe(true);
  expect(Object.keys(local)).toEqual([logoutGenerationKey]);
});

it("reports failed storage and missing or rejected locks rather than successful cleanup", async () => {
  installLocks();
  const denied = {
    setItem() {
      throw new Error("denied");
    },
  } as unknown as Storage;
  expect(await clearEditorialBrowserState(denied)).toBe(false);
  const local = storage();
  local.setItem(oldCopy, "private");
  vi.stubGlobal("navigator", {});
  expect(await clearEditorialBrowserState(local)).toBe(false);
  vi.stubGlobal("navigator", {
    locks: {
      request: async () => {
        throw new Error("timeout");
      },
    },
  });
  expect(await clearEditorialBrowserState(local)).toBe(false);
  expect(local.getItem(oldCopy)).toBe("private");
});

it("reports incomplete cleanup if storage removal fails or another logout interrupts it", async () => {
  installLocks();
  const local = storage();
  local.setItem(oldCopy, "private");
  const failing = new Proxy(local, {
    get(target, name) {
      return name === "removeItem"
        ? () => {
            throw new Error("denied");
          }
        : Reflect.get(target, name);
    },
  });
  expect(await clearEditorialBrowserState(failing)).toBe(false);
  expect(local.getItem(oldCopy)).toBe("private");
  const entered = deferred(),
    release = deferred();
  const holder = navigator.locks.request(
    lifecycleLock,
    { mode: "shared" },
    async () => {
      entered.resolve();
      await release.promise;
    },
  );
  await entered.promise;
  const clearing = clearEditorialBrowserState(local);
  local.setItem(logoutGenerationKey, "superseding logout");
  release.resolve();
  await holder;
  expect(await clearing).toBe(false);
});

it("begins intent before plaintext invalidation and finishes only its own attempt", async () => {
  installLocks();
  const local = storage();
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  local.setItem(oldCopy, "private");
  const attempt = await beginEditorialLogout(local);
  expect(attempt).toBeTruthy();
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
  expect(local.getItem(logoutGenerationKey)).toBeNull();
  expect(await clearEditorialBrowserState(local)).toBe(true);
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
  expect(await finishEditorialLogout(local, attempt!)).toBe(true);
  expect(local.getItem(logoutIntentKey)).toBeNull();
  expect(dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual([
    logoutIntentKey,
    logoutGenerationKey,
    logoutIntentKey,
  ]);
});
it("an older attempt cannot remove a newer retry's intent", async () => {
  installLocks();
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const previous = await beginEditorialLogout(local);
  const retry = await beginEditorialLogout(local);
  expect(retry).not.toBe(previous);
  expect(await finishEditorialLogout(local, previous!)).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe(retry);
  expect(await finishEditorialLogout(local, retry!)).toBe(true);
});
it("intent admissions wait for the same exclusive lifecycle barrier without nested cleanup deadlock", async () => {
  installLocks();
  const request = navigator.locks.request.bind(navigator.locks);
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const gate = deferred();
  const occupied = request(
    lifecycleLock,
    { mode: "shared" },
    () => gate.promise,
  );
  const started = beginEditorialLogout(local);
  await Promise.resolve();
  expect(local.getItem(logoutIntentKey)).toBeNull();
  gate.resolve();
  await occupied;
  const attempt = await started;
  expect(await clearEditorialBrowserState(local)).toBe(true);
  expect(await finishEditorialLogout(local, attempt!)).toBe(true);
});
it("interrupted finishing retains intent and explicit retry can take custody", async () => {
  installLocks();
  const request = navigator.locks.request.bind(navigator.locks);
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const attempt = await beginEditorialLogout(local);
  const gate = deferred();
  const occupied = request(
    lifecycleLock,
    { mode: "shared" },
    () => gate.promise,
  );
  let active = true;
  const finished = finishEditorialLogout(local, attempt!, () => active);
  active = false;
  gate.resolve();
  await occupied;
  expect(await finished).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
  const retry = await beginEditorialLogout(local);
  expect(await clearEditorialBrowserState(local)).toBe(true);
  expect(await finishEditorialLogout(local, retry!)).toBe(true);
});
it("intent storage or lock failure never reports completion", async () => {
  installLocks();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const local = storage();
  const attempt = await beginEditorialLogout(local);
  const broken = {
    ...local,
    getItem: () => {
      throw new Error("storage denied");
    },
  } as unknown as Storage;
  expect(await beginEditorialLogout(broken)).toBeNull();
  expect(await finishEditorialLogout(broken, attempt!)).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
  vi.stubGlobal("navigator", {});
  expect(await finishEditorialLogout(local, attempt!)).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
});

it("finishes removal and vendor navigation in one lock callback with no fallible read after removal", async () => {
  installLocks();
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const attempt = await beginEditorialLogout(local);
  const operations: string[] = [];
  let removed = false;
  const guarded = new Proxy(local, {
    get(target, property) {
      if (property === "getItem")
        return (name: string) => {
          if (removed) throw new Error("post-removal reads unavailable");
          return target.getItem(name);
        };
      if (property === "removeItem")
        return (name: string) => {
          target.removeItem(name);
          removed = true;
          operations.push("remove");
        };
      return Reflect.get(target, property);
    },
  });
  expect(
    await finishEditorialLogout(
      guarded,
      attempt!,
      () => true,
      () => operations.push("vendor-navigation"),
    ),
  ).toBe(true);
  expect(operations).toEqual(["remove", "vendor-navigation"]);
  expect(local.getItem(logoutIntentKey)).toBeNull();
});
it("navigation failure restores absent intent but never overwrites a newer attempt", async () => {
  installLocks();
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const attempt = await beginEditorialLogout(local);
  expect(
    await finishEditorialLogout(
      local,
      attempt!,
      () => true,
      () => {
        throw new Error("navigation denied");
      },
    ),
  ).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
  expect(
    await finishEditorialLogout(
      local,
      attempt!,
      () => true,
      () => {
        local.setItem(logoutIntentKey, "newer-custody");
        throw new Error("navigation denied");
      },
    ),
  ).toBe(false);
  expect(local.getItem(logoutIntentKey)).toBe("newer-custody");
});
it("failed native removal leaves pending custody and never navigates", async () => {
  installLocks();
  const local = storage();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const attempt = await beginEditorialLogout(local);
  const terminal = vi.fn();
  const broken = new Proxy(local, {
    get(target, property) {
      if (property === "removeItem")
        return () => {
          throw new Error("denied");
        };
      return Reflect.get(target, property);
    },
  });
  expect(
    await finishEditorialLogout(broken, attempt!, () => true, terminal),
  ).toBe(false);
  expect(terminal).not.toHaveBeenCalled();
  expect(local.getItem(logoutIntentKey)).toBe(attempt);
});
