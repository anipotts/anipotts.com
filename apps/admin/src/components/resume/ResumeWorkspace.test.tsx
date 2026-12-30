// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

const live = { code: "abcdefghjkmn", isCurrent: true };
let host: HTMLElement;
let root: Root;
beforeEach(() => {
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
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function show() {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(<ResumeWorkspace siteUrl="https://example.com" />),
  );
}
const press = (label: string) =>
  act(async () =>
    [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === label)!
      .click(),
  );
const RESUME = "# Sam Rivera\n## Work\n### Engineer\n";
const pdf = () => host.querySelector('[aria-label="Open the PDF"]')!;
const field = () => host.querySelector("textarea")!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const wait = () => act(async () => vi.advanceTimersByTimeAsync(5000));

it("takes the page down from an old window without saving over newer words", async () => {
  const sent: { action: string; etag: string }[] = [];
  vi.mocked(protectedAdminJson).mockImplementation(async (_url, init) => {
    if (!init?.body) return Response.json({ text: "# Old", etag: "old", live });
    sent.push(JSON.parse(String(init.body)));
    // Another window has saved since this one loaded.
    return Response.json({ text: "# Newer", etag: "newer", live: null });
  });
  await show();
  await press("Take it down");
  await press("Yes, take it down");
  await wait();
  expect(sent.map(({ action }) => action)).toEqual(["take-down"]);
  expect(host.textContent).toContain("Only you can see this");

  // Its next save still names the copy it loaded, so the server refuses it.
  await type("# Old, edited");
  await wait();
  expect(sent.at(-1)).toMatchObject({ action: "save", etag: "old" });
});

it("brings unsaved words back after the session ends", async () => {
  const sent: { text: string; etag: string }[] = [];
  let signedIn = true;
  vi.mocked(protectedAdminJson).mockImplementation(async (_url, init) => {
    if (!init?.body)
      return Response.json({ text: "# Old", etag: "old", live: null });
    if (!signedIn) throw new Error("expired");
    const body = JSON.parse(String(init.body));
    sent.push(body);
    return Response.json({ text: body.text, etag: "new", live: null });
  });
  await show();
  signedIn = false;
  await type("# Old and more");
  await wait();
  expect(localStorage).toHaveLength(1);
  act(() => root.unmount());

  // The ended session empties the page, and signing in loads it afresh.
  signedIn = true;
  await show();
  expect(field().value).toBe("# Old and more");
  await wait();
  expect(sent).toEqual([
    expect.objectContaining({ text: "# Old and more", etag: "old" }),
  ]);
  expect(localStorage).toHaveLength(0);
});

it("keeps going after the page couldn't change", async () => {
  const sent: { action: string; etag: string }[] = [];
  vi.mocked(protectedAdminJson).mockImplementation(async (_url, init) => {
    if (!init?.body) return Response.json({ text: RESUME, etag: "one", live });
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const isFirst = sent.length === 1;
    return Response.json(
      {
        text: body.text,
        etag: "two",
        live: { ...live, isCurrent: !isFirst },
        ...(isFirst && { error: "not_live" }),
      },
      { status: isFirst ? 503 : 200 },
    );
  });
  await show();
  expect(pdf().getAttribute("aria-disabled")).not.toBe("true");
  await type(`${RESUME}More`);
  // The PDF is drawn from the saved words, so it waits for them.
  expect(pdf().getAttribute("aria-disabled")).toBe("true");
  await press("Update");
  expect(host.textContent).toContain("Your words are saved");
  expect(pdf().getAttribute("aria-disabled")).not.toBe("true");
  await press("Update");
  expect(sent.map(({ action, etag }) => [action, etag])).toEqual([
    ["publish", "one"],
    ["publish", "two"],
  ]);
  expect(host.textContent).not.toContain("Update");
});
