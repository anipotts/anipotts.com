import { describe, expect, it } from "vitest";
import {
  conversationName,
  handleText,
  messageText,
  parseConversation,
  recordLine,
  recordName,
} from "./record-line";

// Synthetic records in System's shapes; 555-01xx numbers are reserved.
const record = (
  kind: string,
  metadata: Record<string, unknown> | null,
  extra: Partial<Parameters<typeof recordLine>[0]> = {},
) => ({
  kind,
  title: null,
  body: null,
  metadata,
  assertion: null,
  conversation: null,
  ...extra,
});

describe("who a message is with", () => {
  it("takes the reader's conversation, its name first", () => {
    const chat = parseConversation({
      kind: "message",
      conversation: {
        id: "iMessage;-;sample",
        name: "Casey Example",
        handle: "+12125550100",
        group: false,
      },
    })!;
    expect(conversationName(chat)).toBe("Casey Example");
    expect(conversationName({ ...chat, name: null })).toBe("(212) 555-0100");
    expect(conversationName({ ...chat, name: null, handle: null })).toBe(
      "Unknown sender",
    );
    expect(
      conversationName({ ...chat, name: null, handle: null, group: true }),
    ).toBe("Group chat");
  });

  it("names a listed group by who wrote in it last", () => {
    const named = (people: unknown[], people_total?: number) =>
      conversationName(
        parseConversation({
          kind: "message",
          conversation: { id: "g", group: true, people, people_total },
        })!,
      );
    const casey = { name: "Casey Example", handle: "+12125550100" };
    const unnamed = { name: null, handle: "+12125550101" };
    expect(named([casey, unnamed], 2)).toBe("Casey Example and (212) 555-0101");
    expect(named([casey, unnamed], 3)).toBe(
      "Casey Example, (212) 555-0101 and 1 other",
    );
    expect(named([casey, unnamed, casey], 9)).toMatch(/ and 7 others$/);
    expect(named([])).toBe("Group chat");
  });

  it("falls back to an older reader's own metadata", () => {
    expect(
      parseConversation({
        kind: "message",
        metadata: { chat_guid: "SMS;-;+12125550100", sender_handle: null },
      }),
    ).toEqual({
      id: "SMS;-;+12125550100",
      name: null,
      handle: "+12125550100",
      group: false,
    });
    expect(parseConversation({ kind: "note", metadata: {} })).toBeNull();
    expect(parseConversation({ kind: "message", metadata: null })).toBeNull();
  });

  it("writes a number the way people read one, and leaves the rest", () => {
    expect(handleText("+1 212 555 0100")).toBe("(212) 555-0100");
    expect(handleText("casey@example.com")).toBe("casey@example.com");
    expect(handleText("+442079460000")).toBe("+442079460000");
    expect(handleText(null)).toBeNull();
  });
});

describe("one line of what a record says", () => {
  it("reads a message's words, or what it carried", () => {
    expect(messageText({ body: "Hello\n there " })).toBe("Hello there");
    expect(messageText({ body: "\uFFFC", attachments: 2 })).toBe(
      "2 attachments",
    );
    expect(messageText({ body: null })).toBe("No text saved");
    expect(messageText({ body: "Hello", retracted: true })).toBe(
      "Unsent message",
    );
    expect(
      recordLine(
        record("message", { direction: "sent" }, { body: "On my way" }),
        "Casey Example",
      ),
    ).toBe("You: On my way");
  });

  it.each([
    [
      "browsing_day",
      {
        total_visits: 47,
        top_domains: [{ domain: "example.org" }, { domain: "example.com" }],
      },
      "47 visits on example.org, example.com",
    ],
    [
      "work_day",
      {
        merged_prs: [{}, {}],
        commits: { total: 1, by_repo: { "sample/garden": 1 } },
        releases: [],
      },
      "2 PRs merged, 1 commit in garden",
    ],
    [
      "contact",
      {
        job_title: "Editor",
        organization: "Sample Press",
        handles: [{ value: "+12125550100" }],
      },
      "Editor at Sample Press, (212) 555-0100",
    ],
    ["voice_memo", { duration_seconds: 65.4 }, "1:05 recording"],
    ["group_membership", { message_count: 3 }, "3 messages"],
    [
      "food_order",
      { items: [{ name: "Soup" }, { name: "Bread" }] },
      "Soup, Bread",
    ],
    ["life_event", { summary: "Sample summary" }, "Sample summary"],
  ])("reads a %s", (kind, metadata, line) => {
    expect(recordLine(record(kind, metadata), "Name")).toBe(line);
  });

  it("reads a fact's value in words, whatever its shape", () => {
    const fact = (value: unknown) =>
      recordLine(record("assertion", null, { assertion: { value } }), "Fact");
    expect(fact("Mornings")).toBe("Mornings");
    expect(fact(true)).toBe("Yes");
    expect(fact(["one", "two"])).toBe("one, two");
    expect(fact({ city: "Springfield" })).toBe("City: Springfield");
  });

  it("reads any other kind from its body, without repeating the name", () => {
    const note = (body: string, name = "Reading list") =>
      recordLine(record("note", null, { body }), name);
    expect(note("# Reading list\n\n- First\n- Second")).toBe("First Second");
    expect(note('{"mood":"calm"}')).toBe("Mood: calm");
    expect(note('{"cut": "off')).toBe('{"cut": "off');
    expect(note("Reading list")).toBeNull();
    expect(note("Planning the next release", "Plan")).toBe(
      "Planning the next release",
    );
    expect(note("Plan: ship it", "Plan")).toBe("ship it");
    expect(note("  ")).toBeNull();
  });

  it("names a row by who it is about, where the title is a shared label", () => {
    expect(
      recordName(record("relationship_profile", { contact_name: "Casey" })),
    ).toBe("Casey");
    expect(
      recordName(
        record("connection", { source_label: "Casey", target_label: "Jordan" }),
      ),
    ).toBe("Casey and Jordan");
    expect(recordName(record("note", {}))).toBeNull();
  });
});
