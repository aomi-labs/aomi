import { describe, expect, it } from "vitest";
import type { ThreadMessageLike } from "@assistant-ui/react";
import type { Event } from "@aomi-labs/client";
import {
  createMessageSharer,
  projectDurableRuntimeState,
  projectLiveRuntimeMessages,
  projectRuntimeMessages,
} from "./message-projection";

function meta(sequence: number, turnId: string) {
  return {
    event_id: `event-${sequence}`,
    sequence,
    turn_id: turnId,
    occurred_at: sequence,
  };
}

const firstTurn: Event[] = [
  {
    ...meta(1, "turn-1"),
    type: "message",
    sender: "user",
    content: "hi",
    message_key: "request-1",
  },
  { ...meta(2, "turn-1"), type: "turn_state_changed", state: "processing" },
  {
    ...meta(3, "turn-1"),
    type: "message",
    sender: "agent",
    content: "Hello",
    message_key: "turn-1:response",
    is_streaming: false,
  },
  { ...meta(4, "turn-1"), type: "turn_state_changed", state: "complete" },
];

describe("createMessageSharer", () => {
  it("keeps finished turns' objects while a new turn is sent", () => {
    const share = createMessageSharer();
    const before = share(projectRuntimeMessages(firstTurn));
    // Every projection rebuilds every message.
    expect(projectRuntimeMessages(firstTurn)[1]).not.toBe(before[1]);

    const sending = share(projectRuntimeMessages(firstTurn, "prices"));
    expect(sending).toHaveLength(before.length + 1);
    before.forEach((message, index) => expect(sending[index]).toBe(message));
    expect(sending.at(-1)).toMatchObject({ role: "user" });
  });

  it("replaces a message whose content changed", () => {
    const share = createMessageSharer();
    const before = share(projectRuntimeMessages(firstTurn));
    const edited = firstTurn.map((event) =>
      event.type === "message" && event.sender === "agent"
        ? { ...event, content: "Hello again" }
        : event,
    );
    const after = share(projectRuntimeMessages(edited));
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(JSON.stringify(after[1])).toContain("Hello again");
  });

  it("compares dates by time and messages without ids by position", () => {
    const share = createMessageSharer();
    const message = (at: number, text: string): ThreadMessageLike => ({
      role: "assistant",
      content: [{ type: "text", text }],
      createdAt: new Date(at),
    });
    const [first] = share([message(1, "a")]);
    expect(share([message(1, "a")])[0]).toBe(first);
    expect(share([message(2, "a")])[0]).not.toBe(first);
    expect(share([message(2, "b")])[0]).toMatchObject({
      content: [{ text: "b" }],
    });
  });

  it("reuses completed prefix message objects across live token updates", () => {
    const events: Event[] = [
      ...firstTurn,
      {
        ...meta(5, "turn-2"),
        type: "message",
        sender: "user",
        content: "follow up",
        message_key: "request-2",
      },
      { ...meta(6, "turn-2"), type: "turn_state_changed", state: "processing" },
    ];
    const durable = projectDurableRuntimeState(events);
    const liveChunk = (content: string, revision: number) => ({
      type: "message" as const,
      event_id: "live:turn-2:response",
      message_key: "turn-2:response",
      turn_id: "turn-2",
      runtime_sequence: revision,
      sequence: 6,
      occurred_at: 6,
      sender: "agent" as const,
      content,
      is_streaming: true,
    });

    const first = projectLiveRuntimeMessages(durable, undefined, [
      liveChunk("Hel", 1),
    ]);
    const second = projectLiveRuntimeMessages(durable, undefined, [
      liveChunk("Hello world", 2),
    ]);

    expect(first).toHaveLength(4);
    expect(second).toHaveLength(4);
    // Completed turn-1 user + assistant messages keep exact object identity without re-projection.
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
    expect(second[2]).toMatchObject({ id: "aomi-user-1", role: "user" });
    expect(second[3]).toMatchObject({
      id: "turn:turn-2",
      content: [{ type: "text", text: "Hello world" }],
    });
  });
});
