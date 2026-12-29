// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { ThemePreference } from "@anipotts/brand/theme";
import { moveTheme, settleView } from "../../lib/motion";
import { AdminThemeControls, ThemeControl } from "./ThemeControl";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
});

function Shell() {
  const [mode, setMode] = useState<ThemePreference>("light");
  const changeTheme = (next: ThemePreference) =>
    moveTheme(() => setMode(next), {
      from: mode === "dark" ? "dark" : "light",
      to: next === "dark" ? "dark" : "light",
    });
  return (
    <AdminThemeControls.Provider value={{ mode, changeTheme }}>
      <ThemeControl />
      <output>{mode}</output>
    </AdminThemeControls.Provider>
  );
}

it("steps on from a theme still under the water", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // Water that never finishes, in a browser with no view transitions.
  Element.prototype.animate = (() => ({
    finished: new Promise(() => {}),
    cancel() {},
  })) as never;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(<Shell />));
  const click = () => act(() => host.querySelector("button")!.click());
  const mode = () => host.querySelector("output")!.textContent;
  click();
  expect(mode()).toBe("light");
  click();
  // The first choice has landed and the second is on its way.
  expect(mode()).toBe("dark");
  act(() => settleView());
  expect(mode()).toBe("system");
  act(() => root.unmount());
  host.remove();
});
