// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { rememberDeleted, restoreDeleted, takeDeleted } from "./deleted-record";
import { jsonResponse } from "./test-json-response";

const deleted = {
  record: { kind: "writing", id: "example" },
  revision: 4,
} as const;

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("offers a deleted record back once", () => {
  rememberDeleted(deleted);
  expect(takeDeleted()).toEqual(deleted);
  expect(takeDeleted()).toBeNull();
});

it.each([
  "not json",
  '{"revision":4}',
  '{"record":{"kind":"writing","id":"../x"},"revision":4}',
  '{"record":{"kind":"writing","id":"example"}}',
])("ignores a note it cannot read: %s", (stored) => {
  sessionStorage.setItem("admin:deleted-record", stored);
  expect(takeDeleted()).toBeNull();
});

it("asks for exactly the revision that was deleted", async () => {
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) =>
    jsonResponse(
      JSON.stringify(url.includes("csrf") ? { csrf: "test-only" } : {}),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  await restoreDeleted(deleted);
  const [url, init] = fetcher.mock.calls.at(-1)!;
  expect(url).toBe("/api/editorial/restore?kind=writing&id=example");
  expect(JSON.parse(String(init!.body))).toEqual({ expectedRevision: 4 });
  fetcher.mockImplementation(async (address: string) =>
    address.includes("csrf")
      ? jsonResponse('{"csrf":"test-only"}')
      : jsonResponse("{}", { status: 409 }),
  );
  await expect(restoreDeleted(deleted)).rejects.toThrow("restore refused");
});
