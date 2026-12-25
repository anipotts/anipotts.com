// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { HidePrivateControl } from "./HidePrivateControl";

it("is off until asked for, and says when it is on", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<HidePrivateControl />));
  const button = host.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Hide private");
  expect(button.getAttribute("aria-pressed")).toBe("false");
  await act(async () => button.click());
  expect(button.getAttribute("aria-pressed")).toBe("true");
  await act(async () => button.click());
  expect(button.getAttribute("aria-pressed")).toBe("false");
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
