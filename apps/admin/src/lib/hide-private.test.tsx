// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHidePrivate, useHidePrivate } from "./hide-private";

let host: HTMLElement;
let root: Root;
const Probe = () => <>{useHidePrivate() ? "hidden" : "shown"}</>;
const draw = () => act(async () => root.render(<Probe />));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("hide private", () => {
  it("is off until asked for and keeps only the choice", async () => {
    await draw();
    expect(host.textContent).toBe("shown");
    await act(async () => setHidePrivate(true));
    expect(host.textContent).toBe("hidden");
    expect(localStorage.length).toBe(1);
    await act(async () => setHidePrivate(false));
    expect(host.textContent).toBe("shown");
    expect(localStorage.length).toBe(0);
  });

  it("stays on across a reload", async () => {
    await draw();
    await act(async () => setHidePrivate(true));
    await act(async () => root.unmount());
    root = createRoot(host);
    await draw();
    expect(host.textContent).toBe("hidden");
  });

  it("follows the choice made in another tab", async () => {
    await draw();
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "admin:hide-private",
          newValue: "1",
        }),
      );
    });
    expect(host.textContent).toBe("hidden");
  });

  it("still hides when storage is refused", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("refused");
      },
      setItem: () => {
        throw new Error("refused");
      },
    });
    await draw();
    await act(async () => setHidePrivate(true));
    expect(host.textContent).toBe("hidden");
  });

  it("starts hidden in a browser that says it is automated, until shown", async () => {
    vi.stubGlobal("navigator", { webdriver: true });
    await draw();
    expect(host.textContent).toBe("hidden");
    await act(async () => setHidePrivate(false));
    expect(host.textContent).toBe("shown");
    await act(async () => root.render(null));
    await draw();
    expect(host.textContent).toBe("shown");
  });
});
