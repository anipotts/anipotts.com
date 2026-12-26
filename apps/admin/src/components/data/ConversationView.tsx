import React, { useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { DataReadSession, type DataReader } from "../../lib/data-read-session";
import { useHidePrivate } from "../../lib/hide-private";
import {
  conversationName,
  messageText,
  type Conversation,
} from "../../lib/record-line";
import { clockText, dayKey, hourText } from "../workspace/format";
import { DayLabel, InlineNotice } from "../workspace/Workspace";
import { isPrivateRecord, type DataRecord } from "./data-model";

type Message = {
  id: string;
  sent: boolean;
  text: string;
  /** It carried no words: an attachment, or nothing saved. */
  silent: boolean;
  /** Only the start of a long message came with the conversation. */
  cut: boolean;
  at: string | null;
  tier: string | null;
};
type Thread = { messages: Message[]; earlier: boolean; later: boolean };

const text = (value: unknown) => (typeof value === "string" ? value : null);

function parseMessage(value: unknown): Message | null {
  const item =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null;
  const id = text(item?.record_id);
  if (!item || !id) return null;
  const body =
    text(item.body)
      ?.replace(/\uFFFC/g, "")
      .trim() || null;
  const retracted =
    item.kind === "message_retracted" || item.is_retracted === true;
  return {
    id,
    sent: item.direction === "sent",
    text:
      !retracted && body
        ? body + (item.body_truncated === true ? "…" : "")
        : messageText({
            body: null,
            retracted,
            attachments:
              typeof item.attachments === "number" ? item.attachments : 0,
          }),
    silent: retracted || !body,
    cut: !retracted && item.body_truncated === true,
    at: text(item.occurred_at),
    tier: text(item.tier),
  };
}

/** The open message on its own, until the rest arrives or when the reader
 * cannot serve it. */
function alone(record: DataRecord): Message | null {
  return parseMessage({
    ...record.raw,
    direction: record.metadata?.direction,
    attachments: Array.isArray(record.metadata?.attachments)
      ? record.metadata.attachments.length
      : 0,
    body_truncated: record.nextBodyOffset !== null,
    is_retracted: record.metadata?.is_retracted,
  });
}

/**
 * The messages around the open one, as the conversation they came from: Ani's
 * on the right, the other person's on the left, the open one marked. An older
 * reader serves no conversation, and the message then stands alone.
 */
export function ConversationView({
  record,
  conversation,
  reader,
  onOpen,
}: {
  record: DataRecord;
  conversation: Conversation;
  reader: DataReader;
  /** Opens another message as the panel's record, where it reads in full. */
  onOpen?: (id: string) => void;
}) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [busy, setBusy] = useState<"earlier" | "later" | null>(null);
  const [failed, setFailed] = useState(false);
  const session = useRef(new DataReadSession());
  const hidePrivate = useHidePrivate();

  async function read(id: string): Promise<Thread | null> {
    const result = await session.current.run(reader, {
      method: "conversation",
      id,
    });
    if (!result) return null;
    if (result.state !== "ready") throw new Error("unreadable");
    return {
      messages: (result.data.items as unknown[]).flatMap(
        (item) => parseMessage(item) ?? [],
      ),
      earlier: result.data.earlier === true,
      later: result.data.later === true,
    };
  }

  useEffect(() => {
    const current = session.current;
    let live = true;
    setThread(null);
    setFailed(false);
    setBusy(null);
    read(record.id).then(
      (next) => live && next && setThread(next),
      () => {
        // The open message still shows; there is nothing to retry on a
        // reader that does not serve conversations.
      },
    );
    return () => {
      live = false;
      current.invalidate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, record.id]);

  async function more(side: "earlier" | "later") {
    const edge = thread?.messages.at(side === "earlier" ? 0 : -1);
    if (!thread || !edge || busy) return;
    setBusy(side);
    setFailed(false);
    try {
      const next = await read(edge.id);
      if (!next) return;
      setThread((now) => {
        if (!now) return now;
        const known = new Set(now.messages.map((message) => message.id));
        const fresh = next.messages.filter((message) => !known.has(message.id));
        return side === "earlier"
          ? {
              ...now,
              messages: [...fresh, ...now.messages],
              earlier: next.earlier,
            }
          : {
              ...now,
              messages: [...now.messages, ...fresh],
              later: next.later,
            };
      });
    } catch {
      setFailed(true);
    }
    setBusy(null);
  }

  const own = alone(record);
  // The open message was read in full, or as far as "Read more" has gone; the
  // conversation carries only its start. Each message keeps its own privacy.
  const messages = (thread?.messages ?? (own ? [own] : [])).map((message) => {
    const shown = own && message.id === own.id ? own : message;
    return hidePrivate && isPrivateRecord(shown)
      ? { ...shown, text: "Private message, hidden", silent: true, cut: false }
      : shown;
  });
  const name = conversationName(conversation);
  const step = (side: "earlier" | "later", label: string) => (
    <HStack hAlign="center">
      <Button
        label={label}
        size="sm"
        variant="ghost"
        isLoading={busy === side}
        onClick={() => void more(side)}
      />
    </HStack>
  );
  let day = "";
  return (
    <VStack as="section" gap={3} aria-label={`Conversation with ${name}`}>
      {thread?.earlier && step("earlier", "Earlier messages")}
      <VStack as="ol" gap={1} className="data-thread-list">
        {messages.map((message, index) => {
          const key = dayKey(message.at);
          const opens = key !== day;
          day = key;
          const next = messages[index + 1];
          const ms = Date.parse(message.at ?? "");
          // One time per run: the last bubble before the side, the day or
          // ten minutes change.
          const ends =
            !next ||
            next.sent !== message.sent ||
            dayKey(next.at) !== key ||
            Date.parse(next.at ?? "") - ms > 600_000;
          return (
            <React.Fragment key={message.id}>
              {opens && key && (
                <li className="data-thread-day">
                  <DayLabel day={key} />
                </li>
              )}
              <VStack
                as="li"
                gap={1}
                hAlign={message.sent ? "end" : "start"}
                maxWidth="85%"
                className="data-bubble"
                data-sent={message.sent}
                data-silent={message.silent || undefined}
                aria-current={message.id === record.id || undefined}
              >
                <span className="sr-only">{message.sent ? "You" : name}: </span>
                <p title={Number.isFinite(ms) ? clockText(ms) : undefined}>
                  {message.text}
                </p>
                {message.cut && message.id !== record.id && onOpen && (
                  <Button
                    label="Read full message"
                    size="sm"
                    variant="ghost"
                    onClick={() => onOpen(message.id)}
                  />
                )}
                {ends && Number.isFinite(ms) && (
                  <Text type="supporting" color="secondary">
                    <time dateTime={message.at!}>{hourText(ms)}</time>
                  </Text>
                )}
              </VStack>
            </React.Fragment>
          );
        })}
      </VStack>
      {failed && (
        <InlineNotice tone="warning" title="More messages unreadable" />
      )}
      {thread?.later && step("later", "Later messages")}
    </VStack>
  );
}
