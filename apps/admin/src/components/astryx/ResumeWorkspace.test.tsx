// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { protectedAdminJson } from "../../lib/protected-admin-json";
import { ResumeWorkspace } from "./ResumeWorkspace";

vi.mock("../../lib/protected-admin-json", () => ({
  protectedAdminJson: vi.fn(),
}));
vi.mock("../../lib/editorial-client", async (original) => ({
  ...(await original<typeof import("../../lib/editorial-client")>()),
  readEditorialCsrf: async () => "token",
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("takes the page down from an old window without saving over newer words", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const live = { code: "abcdefghjkmn", isCurrent: true };
  const sent: { action: string; etag: string }[] = [];
  vi.mocked(protectedAdminJson).mockImplementation(async (_url, init) => {
    if (!init?.body) return Response.json({ text: "# Old", etag: "old", live });
    sent.push(JSON.parse(String(init.body)));
    // Another window has saved since this one loaded.
    return Response.json({ text: "# Newer", etag: "newer", live: null });
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () =>
    root.render(<ResumeWorkspace siteUrl="https://example.com" />),
  );
  const press = (label: string) =>
    act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent?.trim() === label)!
        .click(),
    );
  await press("Take it down");
  await press("Yes, take it down");
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(sent.map(({ action }) => action)).toEqual(["take-down"]);
  expect(host.textContent).toContain("Only you can see this");

  // Its next save still names the copy it loaded, so the server refuses it.
  const field = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field, "# Old, edited");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(sent.at(-1)).toMatchObject({ action: "save", etag: "old" });
  act(() => root.unmount());
});
