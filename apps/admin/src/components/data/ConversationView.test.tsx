// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataReader } from "../../lib/data-read-session";
import { setHidePrivate } from "../../lib/hide-private";
import { conversationName } from "../../lib/record-line";
import { foldConversations, parseRecord } from "./data-model";
import { RecordPanel } from "./RecordPanel";

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setHidePrivate(false);
  vi.unstubAllGlobals();
});

const id = (n: number) => `rec-${n.toString(16).padStart(32, "0")}`;
const chat = { id: "sample-chat", name: "Casey Example", handle: null };
const message = (n: number, extra: Record<string, unknown> = {}) => ({
  record_id: id(n),
  kind: "message",
  title: "Received message",
  body: `Synthetic text ${n}`,
  source_id: "synthetic-messages",
  status: "observed",
  tier: "intimate",
  occurred_at: `2026-09-21T16:${String(n).padStart(2, "0")}:00Z`,
  date_precision: "second",
  conversation: { ...chat, group: false },
  metadata: { direction: n % 2 ? "sent" : "received", attachments: [] },
  direction: n % 2 ? "sent" : "received",
  attachments: 0,
  ...extra,
});
const ready = (items: unknown[], earlier = false, later = false) => ({
  state: "ready" as const,
  scope: "owner" as const,
  observedAt: "2026-09-21",
  data: { items, earlier, later },
});
async function show(
  reader: DataReader,
  n = 5,
  extra: Record<string, unknown> = {},
  onOpen?: (id: string) => void,
) {
  await act(async () =>
    root.render(
      <RecordPanel
        record={parseRecord(message(n, extra))}
        busy={false}
        failure={null}
        onMore={vi.fn()}
        reader={reader}
        onOpen={onOpen}
        onClose={() => {}}
      />,
    ),
  );
}
const bubbles = () =>
  [...host.querySelectorAll<HTMLElement>(".data-bubble")].map((item) => ({
    text: item.querySelector("p")!.textContent,
    sent: item.dataset.sent === "true",
    open: item.getAttribute("aria-current") === "true",
  }));
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((item) =>
    item.textContent?.includes(label),
  );

describe("a message in its conversation", () => {
  it("shows both sides around the open message, and reads further each way", async () => {
    const asked: string[] = [];
    const reader: DataReader = async (request) => {
      if (request.method !== "conversation") throw new Error(request.method);
      asked.push(request.id);
      return request.id === id(4)
        ? ready([message(2), message(3), message(4), message(5)], false, true)
        : ready([message(4), message(5), message(6)], true, false);
    };
    await show(reader);
    expect(host.querySelector("h1")?.textContent).toBe("Casey Example");
    expect(bubbles()).toEqual([
      { text: "Synthetic text 4", sent: false, open: false },
      { text: "Synthetic text 5", sent: true, open: true },
      { text: "Synthetic text 6", sent: false, open: false },
    ]);
    expect(button("Later messages")).toBeUndefined();
    await act(async () => button("Earlier messages")!.click());
    expect(asked).toEqual([id(5), id(4)]);
    expect(bubbles().map((item) => item.text)).toEqual(
      [2, 3, 4, 5, 6].map((n) => `Synthetic text ${n}`),
    );
    expect(button("Earlier messages")).toBeUndefined();
  });

  it("keeps the messages it has when reading further fails", async () => {
    let reads = 0;
    await show(async () =>
      ++reads === 1
        ? ready([message(5)], true)
        : { state: "unavailable", message: "" },
    );
    await act(async () => button("Earlier messages")!.click());
    expect(host.textContent).toContain("More messages unreadable");
    expect(bubbles()).toHaveLength(1);
    expect(button("Earlier messages")).toBeDefined();
  });

  it("shows the message alone with a reader that serves no conversation", async () => {
    await show(async () => ({ state: "not_found", message: "" }));
    expect(bubbles()).toEqual([
      { text: "Synthetic text 5", sent: true, open: true },
    ]);
    expect(host.textContent).not.toContain("unreadable");
  });

  it("keeps the whole open message, not the conversation's cut copy", async () => {
    const cut = message(5, { body: "Synth", body_truncated: true });
    await show(async () => ready([message(4), cut]));
    expect(bubbles().map((bubble) => bubble.text)).toEqual([
      "Synthetic text 4",
      "Synthetic text 5",
    ]);
  });

  it("opens another message in full when only its start came", async () => {
    const cut = message(4, { body: "Synth", body_truncated: true });
    const onOpen = vi.fn();
    await show(async () => ready([cut, message(5)]), 5, {}, onOpen);
    expect(bubbles()[0]!.text).toBe("Synth…");
    await act(async () => button("Read full message")!.click());
    expect(onOpen).toHaveBeenCalledWith(id(4));
  });

  it("leaves only the next message's conversation when the record changes", async () => {
    const reader: DataReader = async () => ready([message(4), message(5)]);
    await show(reader, 5);
    await show(reader, 4);
    expect(bubbles().map((item) => item.open)).toEqual([true, false]);
  });

  it("never shows the words of a message marked retracted", async () => {
    await show(async () => ({ state: "not_found", message: "" }), 5, {
      metadata: { direction: "sent", is_retracted: true },
    });
    expect(bubbles()[0]!.text).toBe("Unsent message");
    expect(
      host.querySelector("[aria-label^='Conversation with']")!.textContent,
    ).not.toContain("Synthetic text");
  });

  it("reads and shows none of it while Hide private is on", async () => {
    setHidePrivate(true);
    const reader = vi.fn(async () => ready([message(5)]));
    await show(reader);
    expect(reader).not.toHaveBeenCalled();
    expect(host.innerHTML).not.toContain("Synthetic text");
    expect(host.innerHTML).not.toContain("Casey");
  });
});

describe("a day of one conversation in the list", () => {
  it("is one row led by its newest message, in the list's order", () => {
    const other = { ...chat, id: "other-chat", group: false };
    const rows = foldConversations(
      [
        message(9),
        message(8, { conversation: other }),
        message(7),
        message(6, { kind: "note", conversation: undefined }),
        message(5, { occurred_at: "2026-09-20T16:00:00Z" }),
      ].map((item) => parseRecord(item)!),
    );
    expect(rows.map((row) => row.members)).toEqual([
      [id(9), id(7)],
      [id(8)],
      [id(6)],
      [id(5)],
    ]);
  });

  it("is one row across days when the list goes by person", () => {
    const rows = foldConversations(
      [message(9), message(5, { occurred_at: "2026-09-20T16:00:00Z" })].map(
        (item) => parseRecord(item)!,
      ),
      "person",
    );
    expect(rows.map((row) => row.members)).toEqual([[id(9), id(5)]]);
  });

  it("puts texts to yourself after the day's real conversations", () => {
    const self = { ...chat, id: "self-chat", group: false, self: true };
    const rows = foldConversations(
      [
        message(9, { conversation: self }),
        message(8),
        message(5, { occurred_at: "2026-09-20T16:00:00Z" }),
      ].map((item) => parseRecord(item)!),
    );
    expect(rows.map((row) => row.members)).toEqual([[id(8)], [id(9)], [id(5)]]);
    expect(conversationName(rows[1]!.conversation!)).toBe("Texts to yourself");
  });

  it("keeps every message its own row when the reader serves no conversations", () => {
    const rows = foldConversations(
      [9, 8].map((n) =>
        parseRecord(
          message(n, {
            conversation: undefined,
            metadata: { chat_guid: "SMS;-;+12125550100" },
          }),
        )!,
      ),
    );
    expect(rows.map((row) => row.members)).toEqual([[id(9)], [id(8)]]);
  });
});
