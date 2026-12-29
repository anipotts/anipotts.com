import { vi } from "vitest";

// A fresh jsdom document must not inherit module listeners from the previous one.
export function trackWindowListeners() {
  const listeners: [
    string,
    EventListenerOrEventListenerObject,
    boolean | AddEventListenerOptions | undefined,
  ][] = [];
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  const registration = vi
    .spyOn(window, "addEventListener")
    .mockImplementation((type, listener, options) => {
      if (listener) listeners.push([type, listener, options]);
      add(type, listener, options);
    });
  return () => {
    for (const [type, listener, options] of listeners)
      remove(type, listener, options);
    registration.mockRestore();
  };
}

export function stubMediaQueries() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      matches: false,
      media,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })),
  );
}

// Only for tests that don't simulate a resize. Keep the class local to each test.
export function stubResizeObserver() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}
