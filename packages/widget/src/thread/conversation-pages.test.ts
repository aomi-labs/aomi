import { describe, expect, it } from "vitest";
import type { UserInputAction } from "@aomi-labs/client";
import { conversationPages } from "./conversation-pages";

const first = [
  { id: "user:0", role: "user" },
  { id: "turn:first", role: "assistant" },
];

function answer(id: string): UserInputAction {
  return {
    type: "action",
    id,
    sequence: 10,
    revision: 1,
    event_id: "event:" + id,
    turn_id: "first",
    occurred_at: 20,
    created_at: 10,
    expires_at: null,
    request: {
      type: "user_input",
      kind: "options",
      call_id: id,
      prompt: "Which network?",
      options: [{ id: "base", label: "Base" }],
    },
    state: "submitted",
    result: { status: "user_input", value: { selected: "base" } },
  };
}

describe("horizontal conversation", () => {
  it("keeps the opening, one page per user send, and related notices on that page", () => {
    const pages = conversationPages(
      [
        ...first,
        { id: "notice", role: "assistant" },
        { id: "user:1", role: "user" },
        { id: "turn:second", role: "assistant" },
      ],
      [],
    );
    expect(pages.map((page) => page.messages)).toEqual([[], [0, 1, 2], [3, 4]]);
  });

  it("resumes the same assistant after each decision, ignoring pending, expired and replayed actions", () => {
    const network = answer("network");
    const amount = answer("amount");
    const pages = conversationPages(first, [
      { ...network, state: "pending", result: null },
      {
        ...answer("expired"),
        state: "expired",
        result: { status: "rejected", reason: "expired" },
      },
      network,
      { ...network, revision: 2, state: "completed" },
      amount,
      { ...answer("other"), turn_id: "different" },
    ]);
    expect(pages.map((page) => page.messages)).toEqual([[], [0], [], [1]]);
    expect(pages.map((page) => page.answer?.id)).toEqual([
      undefined,
      undefined,
      "network",
      "amount",
    ]);
    expect(pages.map((page) => page.question?.id)).toEqual([
      undefined,
      "network",
      "amount",
      undefined,
    ]);
  });

  it("keeps a question after an in-turn follow-up on the right segment", () => {
    const pages = conversationPages(
      [
        first[0]!,
        {
          ...first[1]!,
          metadata: {
            custom: { aomiTurnId: "first", aomiTraceClosedAt: 15000 },
          },
        },
        { id: "user:1", role: "user" },
        {
          id: "turn:first#1",
          role: "assistant",
          metadata: { custom: { aomiTurnId: "first" } },
        },
      ],
      [answer("network")],
    );
    expect(pages.map((page) => page.messages)).toEqual([[], [0, 1], [2], [3]]);
  });

  it("only counts an explicit skip, never a cancelled request", () => {
    const action = answer("skip");
    expect(
      conversationPages(first, [
        {
          ...action,
          state: "rejected",
          result: { status: "rejected", reason: "Skipped by user" },
        },
        {
          ...answer("stopped"),
          state: "rejected",
          result: { status: "rejected", reason: "Stopped" },
        },
      ]),
    ).toHaveLength(3);
  });
});
