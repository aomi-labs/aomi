import { describe, expect, it } from "vitest";
import type { ThreadMessageLike } from "@assistant-ui/react";
import type { Event } from "@aomi-labs/client";
import {
  createMessageSharer,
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
});
