import { describe, expect, it } from "vitest";
import {
  projectConversationEvents,
  type Action,
  type CommitView,
  type Event,
  type MessageEvent,
  appendCapabilityHints,
} from "@aomi-labs/client";

import {
  CONTEXT_STEP_TOOL,
  conversationCommits,
  retainedActivityEvents,
  conversationPendingActions,
  logicalTurnRunning,
  projectAssistantMessages,
  projectRuntimeMessages,
  walletContinuationPending,
} from "./message-projection";
import {
  callbackEvents,
  callbackCall,
  callbackRoot,
  callbackTurn,
} from "../../../../tests/fixtures/commit-callback-events";

const meta = (
  sequence: number,
  type: Event["type"],
  turnId: string | null,
) => ({
  event_id: `event-${sequence}`,
  sequence,
  turn_id: turnId,
  occurred_at: 1_735_000_000_000 + sequence,
  type,
});

const edited: Event[] = [
  {
    ...meta(1, "message", "original"),
    type: "message",
    sender: "user",
    message_key: "saved-user",
    content: "Arc",
  },
  {
    ...meta(2, "message", "original"),
    type: "message",
    sender: "agent",
    message_key: "saved-answer",
    content: "Original answer",
  },
  {
    ...meta(3, "turn_state_changed", "original"),
    type: "turn_state_changed",
    state: "complete",
  },
  {
    ...meta(4, "message", "later"),
    type: "message",
    sender: "user",
    message_key: "later-user",
    content: "Later turn",
  },
];

it("shows an Edit or Rerun in place of the replaced message before the server answers", () => {
  const projected = projectRuntimeMessages(
    edited,
    "Base",
    [],
    undefined,
    [],
    "saved-user",
  );
  expect(projected).toEqual([
    expect.objectContaining({
      id: "aomi-user-0",
      role: "user",
      content: [{ type: "text", text: "Base" }],
    }),
  ]);
  expect(logicalTurnRunning(edited, projected, "complete", false, "Base")).toBe(
    true,
  );
});

it("replaces the edited request and later history with the new turn", () => {
  const events: Event[] = [
    ...edited,
    {
      ...meta(5, "branch", "edited"),
      type: "branch",
      kind: "edit",
      target_message_key: "saved-user",
      user_message_key: "saved-user",
      content: "Base",
      removed_message_keys: ["saved-user", "saved-answer", "later-user"],
      removed_turn_ids: ["original", "later"],
    },
    {
      ...meta(6, "message", "edited"),
      type: "message",
      sender: "user",
      message_key: "edited-user",
      content: "Base",
    },
    {
      ...meta(7, "turn_state_changed", "edited"),
      type: "turn_state_changed",
      state: "processing",
    },
  ];
  // The echo stays until its user event lands; the branch already hid the
  // replaced message, so the echo is appended in its place.
  expect(
    projectRuntimeMessages(
      events.slice(0, 5),
      "Base",
      [],
      undefined,
      [],
      "saved-user",
    ).map((message) => message.id),
  ).toEqual(["aomi-user-0"]);
  const projected = projectRuntimeMessages(events);
  expect(projected).toEqual([
    expect.objectContaining({
      id: "aomi-user-0",
      content: [{ type: "text", text: "Base" }],
      metadata: { custom: { aomiUserMessageKey: "edited-user" } },
    }),
  ]);
  expect(logicalTurnRunning(events, projected, "processing")).toBe(true);
});

it("projects first-release branches that edited the user message in place", () => {
  const events: Event[] = [
    {
      ...meta(1, "message", "original"),
      type: "message",
      sender: "user",
      message_key: "saved-user",
      content: "Arc",
    },
    {
      ...meta(2, "message", "original"),
      type: "message",
      sender: "agent",
      message_key: "saved-answer",
      content: "Original answer",
    },
    {
      ...meta(3, "turn_state_changed", "original"),
      type: "turn_state_changed",
      state: "complete",
    },
    {
      ...meta(4, "message", "later"),
      type: "message",
      sender: "user",
      message_key: "later-user",
      content: "Later turn",
    },
    {
      ...meta(5, "branch", "edited"),
      type: "branch",
      kind: "edit",
      target_message_key: "saved-user",
      user_message_key: "saved-user",
      content: "Base",
      removed_message_keys: ["saved-answer", "later-user"],
      removed_turn_ids: ["original", "later"],
    },
    {
      ...meta(6, "turn_state_changed", "edited"),
      type: "turn_state_changed",
      state: "processing",
    },
    {
      ...meta(7, "message", "edited"),
      type: "message",
      sender: "agent",
      message_key: "edited-answer",
      content: "Partial answer",
      is_streaming: true,
    },
  ];
  const projected = projectRuntimeMessages(events);
  expect(projected).toHaveLength(2);
  expect(projected[0]).toMatchObject({
    id: "aomi-user-0",
    content: [{ type: "text", text: "Base" }],
    metadata: { custom: { aomiUserMessageKey: "saved-user" } },
  });
  expect(projected[1]?.id).toBe("turn:edited");
  expect(logicalTurnRunning(events, projected, "processing")).toBe(true);
  const stopped = projectRuntimeMessages(events, undefined, [], "edited");
  expect(stopped[1]?.metadata?.custom).toMatchObject({
    aomiTurnState: "interrupted",
  });
  expect(projectRuntimeMessages(JSON.parse(JSON.stringify(events)))).toEqual(
    projected,
  );
});

it("drops the pending Actions of turns an Edit or Rerun replaced", () => {
  const action = (sequence: number, id: string, turnId: string) =>
    ({
      ...meta(sequence, "action", turnId),
      type: "action",
      id,
      revision: 1,
      state: "pending",
      created_at: sequence,
      expires_at: null,
    }) as unknown as Action;
  const replaced = action(5, "replaced", "later");
  const current = action(8, "current", "edited");
  const events = projectConversationEvents([
    ...edited,
    replaced,
    {
      ...meta(6, "branch", "edited"),
      type: "branch",
      kind: "edit",
      target_message_key: "saved-user",
      user_message_key: "saved-user",
      content: "Base",
      removed_message_keys: ["saved-user", "saved-answer", "later-user"],
      removed_turn_ids: ["original", "later"],
    },
    {
      ...meta(7, "message", "edited"),
      type: "message",
      sender: "user",
      message_key: "edited-user",
      content: "Base",
    },
    current,
  ]);
  expect(conversationPendingActions([replaced, current], events)).toEqual([
    current,
  ]);
  const unchanged = [current];
  expect(conversationPendingActions(unchanged, events)).toBe(unchanged);
});

it("keeps an accepted optimistic turn running before its durable user event", () => {
  const events = callbackEvents;
  expect(
    logicalTurnRunning(
      events,
      projectAssistantMessages(events),
      "processing",
      false,
      "Proceed with the prepared pair",
    ),
  ).toBe(true);
  expect(
    logicalTurnRunning(
      events,
      projectAssistantMessages(events),
      "processing",
      false,
    ),
  ).toBe(false);
});

describe("projectAssistantMessages", () => {
  it("rehydrates the saved cross-turn wallet result as one call and settles its callback", () => {
    const projected = projectAssistantMessages(callbackEvents);
    const assistant = projected.find(
      (message) => message.id === `turn:${callbackRoot}`,
    )!;
    const parts = assistant.content as Array<{
      type: string;
      toolCallId?: string;
      toolName?: string;
      result?: unknown;
    }>;
    expect(
      parts.filter((part) => part.toolCallId === callbackCall),
    ).toHaveLength(1);
    expect(
      parts.find((part) => part.toolCallId === callbackCall)?.result,
    ).toMatchObject({ status: "success" });
    expect(
      parts.filter((part) => part.toolName === "evm_stage_tx"),
    ).toHaveLength(3);
    expect(
      new Set(
        parts
          .filter((part) => part.type === "tool-call")
          .map((part) => part.toolCallId),
      ).size,
    ).toBe(parts.filter((part) => part.type === "tool-call").length);
    expect(logicalTurnRunning(callbackEvents, projected, "processing")).toBe(
      false,
    );
    const beforeComplete = callbackEvents.filter(
      (event) => event.sequence < 32,
    );
    expect(
      logicalTurnRunning(
        beforeComplete,
        projectAssistantMessages(beforeComplete),
        "complete",
      ),
    ).toBe(true);
    expect(
      projectAssistantMessages([
        ...callbackEvents,
        callbackEvents.find((event) => event.sequence === 15)!,
      ]),
    ).toEqual(projected);
  });

  it("does not stop a new active user turn when an older callback completes late", () => {
    const events: Event[] = [
      ...callbackEvents.filter((event) => event.sequence < 32),
      {
        ...meta(33, "message", "new-user-turn"),
        type: "message",
        sender: "user",
        content: "A new question",
      },
      {
        ...meta(34, "turn_state_changed", "new-user-turn"),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(35, "turn_state_changed", callbackTurn),
        type: "turn_state_changed",
        state: "complete",
      },
    ];
    expect(
      logicalTurnRunning(events, projectAssistantMessages(events), "complete"),
    ).toBe(true);
  });

  it("preserves a legacy inline call when a same-name typed call has no shared identity", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "legacy-read",
        tool_name: "read",
        tool_result: ["read", "{}"],
      },
      {
        ...meta(2, "tool_complete", "turn-1"),
        type: "tool_complete",
        id: "typed-read",
        call_id: "distinct-read",
        tool_name: "read",
        result: {},
      },
    ];
    expect(projectAssistantMessages(events)[0]?.content).toHaveLength(2);
  });

  it("keeps frontend capability hints out of optimistic and server user messages", () => {
    const hinted = appendCapabilityHints("swap one eth", {
      policy: "auto",
      resolvedMode: "direct",
      capabilities: [
        { kind: "package", id: "aomi/uniswap" },
        { kind: "chain", id: "eip155:8453" },
      ],
    });

    expect(projectRuntimeMessages([], hinted)[0]).toMatchObject({
      content: [{ type: "text", text: "swap one eth" }],
      metadata: {
        custom: {
          aomiCapabilityHints: [
            { kind: "package", id: "aomi/uniswap" },
            { kind: "chain", id: "eip155:8453" },
          ],
        },
      },
    });
    expect(
      projectAssistantMessages([
        {
          ...meta(1, "message", "turn-1"),
          type: "message",
          sender: "user",
          content: hinted,
          message_key: "user-1",
        },
      ])[0],
    ).toMatchObject({
      content: [{ type: "text", text: "swap one eth" }],
      metadata: {
        custom: {
          aomiCapabilityHints: [
            { kind: "package", id: "aomi/uniswap" },
            { kind: "chain", id: "eip155:8453" },
          ],
        },
      },
    });
  });

  it("matches the optimistic user echo to the server's event by id", () => {
    const optimistic = projectRuntimeMessages([], "hello");
    const canonical = projectRuntimeMessages([
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "hello",
        message_key: "server-generated-id",
      },
    ]);

    expect(optimistic[0]).toMatchObject({
      id: "aomi-user-0",
      role: "user",
      content: [{ type: "text", text: "hello" }],
    });
    expect(canonical[0]).toMatchObject({
      id: optimistic[0]?.id,
      role: "user",
      content: [{ type: "text", text: "hello" }],
    });
  });

  it("projects one ordered turn without owning a second reducer", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "swap",
        message_key: "user-1",
      },
      {
        ...meta(2, "tool_update", "turn-1"),
        type: "tool_update",
        id: "tool-1",
        call_id: "call-1",
        tool_name: "quote",
        result: { stage: "started" },
      },
      {
        ...meta(3, "tool_complete", "turn-1"),
        type: "tool_complete",
        id: "tool-1",
        call_id: "call-1",
        tool_name: "quote",
        result: { amount: "1" },
      },
      {
        ...meta(4, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Done",
        message_key: "agent-1",
      },
    ];

    const projected = projectAssistantMessages(events);
    expect(projected).toHaveLength(2);
    expect(projected[0]).toMatchObject({ role: "user" });
    expect(projected[1]?.content).toMatchObject([
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "quote",
        result: { amount: "1" },
      },
      { type: "text", text: "Done" },
    ]);
  });

  it("projects inline tool_result message events as tool parts", () => {
    // The recorder bridges inline tool steps as agent messages carrying the
    // [topic, json] tuple; the contract-typed events never arrive for them.
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "tool-step-1",
        tool_call_id: "call-balance-1",
        tool_name: "get_balance",
        tool_arguments: { owner: "vitalik.eth" },
        tool_result: ["Read vitalik.eth ETH balance", '{"balance_eth":"6.64"}'],
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "vitalik.eth holds 6.64 ETH",
        message_key: "agent-1",
      },
    ];

    expect(projectAssistantMessages(events)[0]?.content).toMatchObject([
      {
        type: "tool-call",
        toolCallId: "call-balance-1",
        toolName: "get_balance",
        args: { owner: "vitalik.eth" },
        result: { balance_eth: "6.64" },
      },
      { type: "text", text: "vitalik.eth holds 6.64 ETH" },
    ]);
  });

  it.each(["evm_commit_txs", "run_workflow"])(
    "keeps a %s wallet continuation in its originating assistant row",
    (toolName) => {
      const events: Event[] = [
        {
          ...meta(1, "message", "turn-1"),
          type: "message",
          sender: "user",
          content: "Send the payment",
        },
        {
          ...meta(2, "message", "turn-1"),
          type: "message",
          sender: "agent",
          content: "",
          message_key: "commit-step",
          tool_name: toolName,
          tool_result: [
            "Commit",
            JSON.stringify({
              commits: [
                { commit_id: "commit-1", batch: { batch_id: "batch-1" } },
              ],
            }),
          ],
        },
        {
          ...meta(3, "turn_state_changed", "turn-1"),
          type: "turn_state_changed",
          state: "complete",
        },
        {
          ...meta(4, "turn_state_changed", "broadcast-terminal:batch-1"),
          type: "turn_state_changed",
          state: "processing",
        },
        {
          ...meta(5, "message", "broadcast-terminal:batch-1"),
          type: "message",
          sender: "agent",
          content: "Payment confirmed.",
          message_key: "broadcast-terminal:batch-1:response",
          is_streaming: true,
        },
        {
          ...meta(6, "turn_state_changed", "broadcast-terminal:batch-1"),
          type: "turn_state_changed",
          state: "complete",
        },
      ];

      const beforeCallback = projectAssistantMessages(events.slice(0, 3));
      const streaming = projectAssistantMessages(events.slice(0, 5));
      const complete = projectAssistantMessages(events);
      const live = projectRuntimeMessages(events.slice(0, 4), undefined, [
        events[4] as Extract<Event, { type: "message" }>,
      ]);
      expect(streaming).toHaveLength(2);
      expect(live).toHaveLength(2);
      expect(complete).toHaveLength(2);
      expect(streaming[1]?.id).toBe(beforeCallback[1]?.id);
      expect(live[1]?.id).toBe(beforeCallback[1]?.id);
      expect(streaming[1]?.metadata?.custom).toMatchObject({
        aomiFinalAnswerStartIndex: 1,
      });
      expect(live[1]?.metadata?.custom).toMatchObject({
        aomiFinalAnswerStartIndex: 1,
      });
      expect(complete[1]?.content).toMatchObject([
        { type: "tool-call", toolName },
        { type: "text", text: "Payment confirmed." },
      ]);

      const following = projectAssistantMessages([
        ...events,
        {
          ...meta(7, "message", "turn-2"),
          type: "message",
          sender: "user",
          content: "Another request",
        },
        {
          ...meta(8, "message", "turn-2"),
          type: "message",
          sender: "agent",
          content: "Another answer",
        },
      ]);
      expect(following).toHaveLength(4);
      expect(following[1]?.id).toBe(beforeCallback[1]?.id);
      expect(following[3]?.content).toEqual([
        { type: "text", text: "Another answer" },
      ]);
    },
  );

  it("keeps a two-transaction batch open through wallet receipts and settles on its final callback", () => {
    // The wire emits one admission with two CommitViews, then one terminal
    // ToolCompletion per member. Only the batch id owns the model callback.
    const batchId = "batch-1";
    const callbackId = `broadcast-terminal:${batchId}`;
    const admission = {
      commits: [
        { commit_id: "commit-1", batch: { batch_id: batchId } },
        { commit_id: "commit-2", batch: { batch_id: batchId } },
      ],
    };
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "Approve and supply",
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "commit-admission",
        tool_call_id: "commit-call",
        tool_name: "evm_commit_txs",
        tool_result: ["Commit", JSON.stringify(admission)],
      },
      {
        ...meta(3, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Your wallet approval is required.",
        message_key: "turn-1:note",
      },
      {
        ...meta(4, "turn_state_changed", "turn-1"),
        type: "turn_state_changed",
        state: "complete",
      },
      ...["commit-1", "commit-2"].map(
        (commitId, index) =>
          ({
            ...meta(5 + index, "tool_complete", "turn-1"),
            type: "tool_complete",
            id: `receipt-${index}`,
            call_id: "commit-call",
            tool_name: "evm_commit_txs",
            result: {
              status: "success",
              commit_id: commitId,
              identifier: { kind: "hash", value: `0x${index}` },
              pending_ids: [{ id: index + 1, chain: "evm" }],
            },
          }) as Event,
      ),
      {
        ...meta(7, "turn_state_changed", callbackId),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(8, "message", callbackId),
        type: "message",
        sender: "agent",
        content: "Both transactions succeeded.",
        message_key: `${callbackId}:response`,
        is_streaming: false,
      },
      {
        ...meta(9, "turn_state_changed", callbackId),
        type: "turn_state_changed",
        state: "complete",
      },
    ];

    const wallet = {
      commits: [
        {
          state: "needs_signature",
          commit_id: "commit-1",
          batch: { batch_id: batchId },
          wallet_attempt: { state: "awaiting_wallet", transaction_id: null },
        } as CommitView,
      ],
    };
    const waiting = events.slice(0, 4);
    expect(
      logicalTurnRunning(
        waiting,
        projectAssistantMessages(waiting),
        "complete",
        false,
        undefined,
        wallet,
      ),
    ).toBe(false);
    expect(
      walletContinuationPending([callbackId], waiting, {
        ...wallet,
        commitController: { submissionPhase: () => "awaiting_wallet" },
      }),
    ).toBe(true);
    expect(
      walletContinuationPending([callbackId], events.slice(0, 7), wallet),
    ).toBe(true);

    for (const count of [4, 6, 7, 8]) {
      const phase = events.slice(0, count);
      const assistant = projectAssistantMessages(phase)[1];
      const ids = (
        assistant?.metadata?.custom as
          | { aomiContinuationTurnIds?: string[] }
          | undefined
      )?.aomiContinuationTurnIds;
      expect(ids).toEqual([callbackId]);
      expect(walletContinuationPending(ids ?? [], phase)).toBe(true);
      expect(
        logicalTurnRunning(phase, projectAssistantMessages(phase), "complete"),
      ).toBe(true);
    }

    const projected = projectAssistantMessages(events);
    const assistant = projected[1];
    const ids = (
      assistant?.metadata?.custom as
        | { aomiContinuationTurnIds?: string[] }
        | undefined
    )?.aomiContinuationTurnIds;
    expect(projected).toHaveLength(2);
    expect(assistant).toMatchObject({
      id: "turn:turn-1",
      metadata: {
        custom: {
          aomiContinuationTurnIds: [callbackId],
          aomiFinalAnswerStartIndex: 2,
        },
      },
    });
    expect(walletContinuationPending(ids ?? [], events)).toBe(false);
    expect(logicalTurnRunning(events, projected, "complete")).toBe(false);
  });

  it("settles a completed callback without a response message", () => {
    const callbackId = "broadcast-terminal:batch-1";
    expect(
      walletContinuationPending(
        [callbackId],
        [
          {
            ...meta(1, "turn_state_changed", callbackId),
            type: "turn_state_changed",
            state: "complete",
          },
        ],
      ),
    ).toBe(false);
  });

  it("groups a namespaced typed commit callback after a later user turn", () => {
    const projected = projectAssistantMessages([
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "First request",
      },
      {
        ...meta(2, "tool_complete", "turn-1"),
        type: "tool_complete",
        id: "tool-1",
        call_id: "commit-call",
        tool_name: "wallet::svm_commit_tx",
        result: { commits: [{ commit_id: "commit-1" }] },
      },
      {
        ...meta(3, "message", "turn-2"),
        type: "message",
        sender: "user",
        content: "Second request",
      },
      {
        ...meta(4, "message", "turn-2"),
        type: "message",
        sender: "agent",
        content: "Second answer",
      },
      {
        ...meta(5, "message", "broadcast-terminal:commit-1"),
        type: "message",
        sender: "agent",
        content: "First operation finished",
        message_key: "broadcast-terminal:commit-1:response",
      },
    ]);

    expect(projected).toHaveLength(4);
    expect(projected[1]).toMatchObject({
      id: "turn:turn-1",
      content: [
        { type: "tool-call", toolName: "wallet::svm_commit_tx" },
        { type: "text", text: "First operation finished" },
      ],
      metadata: { custom: { aomiFinalAnswerStartIndex: 1 } },
    });
    expect(projected[3]).toMatchObject({ id: "turn:turn-2" });
  });

  it("folds five unsigned expiries into one response on their original turn", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "requests",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({ commits: ids.map((commit_id) => ({ commit_id })) }),
        ],
      },
    ];
    for (const [index, id] of ids.entries()) {
      const turn = `broadcast-terminal:${id}`;
      events.push({
        ...meta(index + 2, "message", turn),
        type: "message",
        sender: "agent",
        message_key: `${turn}:response`,
        content: "Wallet request expired before signing.",
      });
    }
    const projected = projectAssistantMessages(events);
    expect(projected).toHaveLength(1);
    expect(projected[0]?.content).toMatchObject([
      { type: "tool-call" },
      { type: "text", text: "5 wallet requests expired before signing." },
    ]);
  });

  it("keeps nested durable callbacks in the original turn with only the final response outside the trace", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "Complete both payments",
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "commit-a",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({
            commits: [{ commit_id: "a", batch: { batch_id: "batch-a" } }],
          }),
        ],
      },
      {
        ...meta(3, "turn_state_changed", "turn-1"),
        type: "turn_state_changed",
        state: "complete",
      },
      {
        ...meta(4, "turn_state_changed", "broadcast-terminal:batch-a"),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(5, "message", "broadcast-terminal:batch-a"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "broadcast-terminal:batch-a:trace:commit-b",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({
            commits: [{ commit_id: "b", batch: { batch_id: "batch-b" } }],
          }),
        ],
      },
      {
        ...meta(6, "message", "broadcast-terminal:batch-a"),
        type: "message",
        sender: "agent",
        content: "The first payment finished; approve the second.",
        message_key: "broadcast-terminal:batch-a:trace:note-a",
      },
      {
        ...meta(7, "turn_state_changed", "broadcast-terminal:batch-a"),
        type: "turn_state_changed",
        state: "complete",
      },
      {
        ...meta(8, "turn_state_changed", "broadcast-terminal:batch-b"),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(9, "message", "broadcast-terminal:batch-b"),
        type: "message",
        sender: "agent",
        content: "Both payments finished.",
        message_key: "broadcast-terminal:batch-b:response",
      },
      {
        ...meta(10, "turn_state_changed", "broadcast-terminal:batch-b"),
        type: "turn_state_changed",
        state: "complete",
      },
    ];
    const awaitingSecondCallback = projectAssistantMessages(events.slice(0, 8));
    const streamingSecondCallback = projectRuntimeMessages(
      events.slice(0, 8),
      undefined,
      [events[8] as Extract<Event, { type: "message" }>],
    );
    const projected = projectAssistantMessages(events);
    expect(awaitingSecondCallback).toHaveLength(2);
    expect(streamingSecondCallback).toHaveLength(2);
    expect(streamingSecondCallback[1]?.metadata?.custom).toMatchObject({
      aomiFinalAnswerStartIndex: 3,
    });
    expect(awaitingSecondCallback[1]?.metadata?.custom).toMatchObject({
      aomiContinuationTurnIds: [
        "broadcast-terminal:batch-a",
        "broadcast-terminal:batch-b",
      ],
    });
    expect(awaitingSecondCallback[1]?.metadata?.custom).not.toHaveProperty(
      "aomiFinalAnswerStartIndex",
    );
    expect(projected).toHaveLength(2);
    expect(projected[1]).toMatchObject({
      id: "turn:turn-1",
      content: [
        { type: "tool-call", toolName: "evm_commit_txs" },
        { type: "tool-call", toolName: "evm_commit_txs" },
        {
          type: "text",
          text: "The first payment finished; approve the second.",
        },
        { type: "text", text: "Both payments finished." },
      ],
      metadata: {
        custom: {
          aomiFinalAnswerStartIndex: 3,
          aomiContinuationTurnIds: [
            "broadcast-terminal:batch-a",
            "broadcast-terminal:batch-b",
          ],
        },
      },
    });
  });

  it("answers with the sibling callback that finished last, not the first", () => {
    // One commit per chain: Base's callback runs first and only knows about
    // Base; Arbitrum's runs later and reports everything.
    const base = "broadcast-terminal:batch-base";
    const arb = "broadcast-terminal:batch-arb";
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "user",
        content: "Withdraw on both chains",
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "commit-arb",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({
            commits: [{ commit_id: "arb", batch: { batch_id: "batch-arb" } }],
          }),
        ],
      },
      {
        ...meta(3, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "commit-base",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({
            commits: [{ commit_id: "base", batch: { batch_id: "batch-base" } }],
          }),
        ],
      },
      {
        ...meta(4, "turn_state_changed", "turn-1"),
        type: "turn_state_changed",
        state: "complete",
      },
      {
        ...meta(5, "turn_state_changed", base),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(6, "message", base),
        type: "message",
        sender: "agent",
        content: "Base is done; Arbitrum is still pending.",
        message_key: `${base}:response`,
      },
      {
        ...meta(7, "turn_state_changed", base),
        type: "turn_state_changed",
        state: "complete",
      },
      {
        ...meta(8, "turn_state_changed", arb),
        type: "turn_state_changed",
        state: "processing",
      },
      {
        ...meta(9, "message", arb),
        type: "message",
        sender: "agent",
        content: "Arbitrum confirmed; checking the bridge.",
        message_key: `${arb}:trace:note`,
      },
      {
        ...meta(10, "message", arb),
        type: "message",
        sender: "agent",
        content: "Everything completed.",
        message_key: `${arb}:response`,
      },
      {
        ...meta(11, "turn_state_changed", arb),
        type: "turn_state_changed",
        state: "complete",
      },
    ];
    const afterBase = projectAssistantMessages(events.slice(0, 8));
    expect(afterBase[1]?.metadata?.custom).toMatchObject({
      aomiFinalAnswerStartIndex: 2,
    });
    const projected = projectAssistantMessages(events);
    expect(projected).toHaveLength(2);
    expect(projected[1]).toMatchObject({
      id: "turn:turn-1",
      content: [
        { type: "tool-call", toolName: "evm_commit_txs" },
        { type: "tool-call", toolName: "evm_commit_txs" },
        { type: "text", text: "Base is done; Arbitrum is still pending." },
        { type: "text", text: "Arbitrum confirmed; checking the bridge." },
        { type: "text", text: "Everything completed." },
      ],
      metadata: { custom: { aomiFinalAnswerStartIndex: 4 } },
    });
    const withoutBaseState = projectAssistantMessages(
      events.filter(
        (event) =>
          event.turn_id !== base || event.type !== "turn_state_changed",
      ),
    );
    expect(withoutBaseState[1]?.metadata?.custom).toMatchObject({
      aomiFinalAnswerStartIndex: 4,
    });
  });

  it("keeps malformed cyclic callback ancestry in separate rows", () => {
    const projected = projectAssistantMessages([
      {
        ...meta(1, "tool_complete", "broadcast-terminal:a"),
        type: "tool_complete",
        id: "tool-b",
        call_id: "call-b",
        tool_name: "evm_commit_txs",
        result: { commits: [{ commit_id: "b" }] },
      },
      {
        ...meta(2, "tool_complete", "broadcast-terminal:b"),
        type: "tool_complete",
        id: "tool-a",
        call_id: "call-a",
        tool_name: "evm_commit_txs",
        result: { commits: [{ commit_id: "a" }] },
      },
    ]);

    expect(projected.map((message) => message.id)).toEqual([
      "turn:broadcast-terminal:a",
      "turn:broadcast-terminal:b",
    ]);
  });

  it("groups legacy null-turn tools and answers by their preceding user message", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", null),
        type: "message",
        sender: "user",
        content: "first",
      },
      {
        ...meta(2, "message", null),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "first-tool-1",
        tool_name: "search",
        tool_result: ["Search", '{"matches":2}'],
      },
      {
        ...meta(3, "message", null),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "first-tool-2",
        tool_name: "inspect",
        tool_result: ["Inspect", '{"valid":true}'],
      },
      {
        ...meta(4, "message", null),
        type: "message",
        sender: "agent",
        content: "First answer",
      },
      {
        ...meta(5, "message", null),
        type: "message",
        sender: "user",
        content: "second",
      },
      {
        ...meta(6, "message", null),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "second-tool",
        tool_name: "quote",
        tool_result: ["Quote", '{"price":"1"}'],
      },
      {
        ...meta(7, "message", null),
        type: "message",
        sender: "agent",
        content: "Second answer",
      },
    ];

    const firstPage = projectAssistantMessages(events.slice(0, 4));
    const projected = projectAssistantMessages(events);

    expect(projected).toHaveLength(4);
    expect(projected[1]).toMatchObject({
      id: firstPage[1]?.id,
      role: "assistant",
      content: [
        { type: "tool-call", toolName: "search", result: { matches: 2 } },
        { type: "tool-call", toolName: "inspect", result: { valid: true } },
        { type: "text", text: "First answer" },
      ],
    });
    expect(projected[3]).toMatchObject({
      role: "assistant",
      content: [
        { type: "tool-call", toolName: "quote", result: { price: "1" } },
        { type: "text", text: "Second answer" },
      ],
    });
  });

  it("trusts explicit turn ids and deduplicates null-turn typed completions", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", "canonical-turn"),
        type: "message",
        sender: "agent",
        content: "Canonical",
      },
      {
        ...meta(2, "message", null),
        type: "message",
        sender: "user",
        content: "legacy",
      },
      {
        ...meta(3, "message", null),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "inline-quote",
        tool_call_id: "typed-quote",
        tool_name: "quote",
        tool_result: ["Quote", '{"price":"old"}'],
      },
      {
        ...meta(4, "tool_complete", null),
        type: "tool_complete",
        id: "quote",
        call_id: "typed-quote",
        tool_name: "quote",
        result: { price: "new" },
      },
    ];

    const projected = projectAssistantMessages(events);
    expect(projected[0]?.id).toBe("turn:canonical-turn");
    expect(projected[2]?.content).toEqual([
      {
        type: "tool-call",
        toolCallId: "typed-quote",
        toolName: "quote",
        args: undefined,
        result: { price: "new" },
        running: false,
      },
    ]);
  });

  it("starts a new legacy group after a user message with an explicit turn id", () => {
    const projected = projectAssistantMessages([
      {
        ...meta(1, "message", null),
        type: "message",
        sender: "user",
        content: "legacy",
      },
      {
        ...meta(2, "message", null),
        type: "message",
        sender: "agent",
        content: "Legacy answer",
      },
      {
        ...meta(3, "message", "canonical-turn"),
        type: "message",
        sender: "user",
        content: "canonical request",
      },
      {
        ...meta(4, "message", null),
        type: "message",
        sender: "agent",
        content: "Imported answer after canonical user",
      },
    ]);

    expect(projected).toHaveLength(4);
    expect(projected[1]?.id).toBe("turn:legacy:event-1");
    expect(projected[3]?.id).toBe("turn:legacy:event-3");
  });

  it("keeps an inline tool's trace when a different tool completed typed in the same turn", () => {
    const events: Event[] = [
      {
        ...meta(1, "tool_complete", "turn-1"),
        type: "tool_complete",
        id: "tool-1",
        call_id: "call-quote",
        tool_name: "get_quote",
        result: { price: "2437" },
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "tool-step-balance",
        tool_name: "get_balance",
        tool_result: ["Read balance", '{"balance_eth":"6.64"}'],
      },
      {
        ...meta(3, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Done",
        message_key: "agent-1",
      },
    ];

    expect(projectAssistantMessages(events)[0]?.content).toMatchObject([
      {
        type: "tool-call",
        toolCallId: "call-quote",
        toolName: "get_quote",
      },
      {
        type: "tool-call",
        toolCallId: "inline:tool-step-balance",
        toolName: "get_balance",
        result: { balance_eth: "6.64" },
      },
      { type: "text", text: "Done" },
    ]);
  });

  it("prefers typed tool completion when both wire shapes are present", () => {
    const events: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "",
        message_key: "tool-step-1",
        tool_call_id: "call-1",
        tool_name: "get_balance",
        tool_result: ["Read balance", '{"balance_eth":"6.64"}'],
      },
      {
        ...meta(2, "tool_complete", "turn-1"),
        type: "tool_complete",
        id: "tool-1",
        call_id: "call-1",
        tool_name: "get_balance",
        result: { balance_eth: "6.64" },
      },
      {
        ...meta(3, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Done",
        message_key: "agent-1",
      },
    ];

    expect(projectAssistantMessages(events)[0]?.content).toEqual([
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "get_balance",
        args: undefined,
        result: { balance_eth: "6.64" },
        running: false,
      },
      { type: "text", text: "Done" },
    ]);
  });

  it("replaces streaming message revisions by message key", () => {
    const messages: Event[] = [
      {
        ...meta(1, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Do",
        message_key: "agent-1",
        is_streaming: true,
      },
      {
        ...meta(2, "message", "turn-1"),
        type: "message",
        sender: "agent",
        content: "Done",
        message_key: "agent-1",
        is_streaming: false,
      },
    ];

    expect(projectAssistantMessages(messages)[0]?.content).toEqual([
      { type: "text", text: "Done" },
    ]);
  });
});

it("targets the completed callback response rather than its projected parent for rerun", () => {
  const answer = projectAssistantMessages(callbackEvents).find(
    (message) => message.id === `turn:${callbackRoot}`,
  );
  expect(answer?.metadata?.custom?.aomiResponseMessageKey).toBe(
    `${callbackTurn}:response`,
  );
  const beforeComplete = callbackEvents.filter((event) => event.sequence < 32);
  const pending = projectAssistantMessages(beforeComplete).find(
    (message) => message.id === `turn:${callbackRoot}`,
  );
  expect(pending?.metadata?.custom?.aomiResponseMessageKey).not.toBe(
    `${callbackTurn}:response`,
  );
});

it("places context steps in the turn's trace in event order", () => {
  const events: Event[] = [
    {
      ...meta(1, "message", "turn-ctx"),
      type: "message",
      sender: "user",
      message_key: "turn-ctx:prompt",
      content: "scan everything",
    },
    {
      ...meta(2, "tool_output_trimmed", "turn-ctx"),
      type: "tool_output_trimmed",
      tool: "hoodit_scan",
      id: "t_142a",
      bytes: 2_200_000,
      tokens: 14_000,
    },
    {
      ...meta(3, "context_compacting", "turn-ctx"),
      type: "context_compacting",
      id: "c_1",
      tokens_before: 151_000,
    },
    {
      ...meta(4, "context_compacted", "turn-ctx"),
      type: "context_compacted",
      id: "c_1",
      published: true,
      tokens_before: 151_000,
      tokens_after: 38_000,
      duration_ms: 2_400,
    },
    {
      ...meta(5, "message", "turn-ctx"),
      type: "message",
      sender: "agent",
      message_key: "turn-ctx:response",
      content: "Done.",
    },
  ];
  const [, assistant] = projectAssistantMessages(events);
  const content = assistant?.content as Array<Record<string, unknown>>;
  expect(content.map((part) => part.toolName ?? part.type)).toEqual([
    CONTEXT_STEP_TOOL,
    CONTEXT_STEP_TOOL,
    "text",
  ]);
  expect(content[0]?.args).toEqual({
    kind: "trimmed",
    tool: "hoodit_scan",
    id: "t_142a",
    bytes: 2_200_000,
    tokens: 14_000,
  });
  expect(content[1]?.args).toEqual({
    kind: "compacted",
    published: true,
    tokensBefore: 151_000,
    tokensAfter: 38_000,
    durationMs: 2_400,
  });
});

describe("follow-ups within a turn", () => {
  const steered: Event[] = [
    {
      ...meta(1, "message", "t"),
      type: "message",
      sender: "user",
      message_key: "t:prompt",
      content: "buy 0xabc",
    },
    {
      ...meta(2, "message", "t"),
      type: "message",
      sender: "agent",
      message_key: "t:a1",
      content: "Looking it up",
    },
    {
      ...meta(3, "message", "t"),
      type: "message",
      sender: "user",
      message_key: "t:steer:1",
      content: "use $5",
    },
    {
      ...meta(4, "message", "t"),
      type: "message",
      sender: "agent",
      message_key: "t:a2",
      content: "Buying $5",
    },
  ];

  it("splits the turn's work at the follow-up", () => {
    const messages = projectAssistantMessages(steered);
    expect(messages.map((message) => [message.role, message.id])).toEqual([
      ["user", "aomi-user-0"],
      ["assistant", "turn:t"],
      ["user", "aomi-user-1"],
      ["assistant", "turn:t#1"],
    ]);
    expect(messages[1]!.metadata?.custom).toMatchObject({
      aomiTurnId: "t",
      aomiTraceClosedAt: steered[2]!.occurred_at,
    });
    expect(messages[3]!.metadata?.custom).toMatchObject({
      aomiTurnId: "t",
      aomiTraceStartedAt: steered[2]!.occurred_at,
    });
    expect(messages[3]!.metadata?.custom?.aomiTraceClosedAt).toBeUndefined();
  });

  it("echoes a follow-up until the turn takes it, under the same id", () => {
    const pending = projectRuntimeMessages(
      steered.slice(0, 2),
      undefined,
      [],
      undefined,
      [],
      undefined,
      ["use $5"],
    );
    expect(pending.at(-1)).toMatchObject({
      id: "aomi-user-1",
      role: "user",
      content: [{ type: "text", text: "use $5" }],
    });
  });
});

describe("rerun and wallet callbacks", () => {
  const committed = (sequence: number, turnId: string, id: string): Event => ({
    ...meta(sequence, "message", turnId),
    type: "message",
    sender: "agent",
    content: "",
    tool_name: "evm_commit_txs",
    tool_result: ["Withdraw", JSON.stringify({ commits: [{ commit_id: id }] })],
  });

  it("removes late and chained wallet callbacks with a rerun but keeps sent history", () => {
    const sent = {
      commit_id: "second",
      state: "confirmed",
      transaction_id: "0xabc",
    };
    const ledger: Event[] = [
      committed(1, "original", "first"),
      {
        ...meta(2, "branch", "rerun"),
        type: "branch",
        kind: "regenerate",
        target_message_key: "saved-user",
        user_message_key: "saved-user",
        content: "Try again",
        removed_message_keys: ["saved-user"],
        removed_turn_ids: ["original"],
      } as Event,
      committed(3, "broadcast-terminal:first", "second"),
      {
        ...meta(4, "tool_complete", "broadcast-terminal:second"),
        type: "tool_complete",
        id: "workflow",
        call_id: "call-workflow",
        tool_name: "run_workflow",
        result: { commits: [{ commit_id: "unsent" }] },
      },
      committed(5, "rerun", "current"),
    ];
    const current = { commit_id: "current" };
    expect(projectConversationEvents(ledger)).toEqual([ledger[4]]);
    expect(
      conversationCommits([sent, { commit_id: "unsent" }, current], ledger),
    ).toEqual([sent, current]);
    expect(retainedActivityEvents([sent], ledger)).toEqual([ledger[2]]);
  });

  it("drops an unsent commit made in a turn a Rerun removed, keeps others", () => {
    const sent = {
      commit_id: "sent-commit",
      state: "confirmed",
      transaction_id: "0xabc",
    };
    const commits = [
      { commit_id: "removed-commit" },
      { commit_id: "kept-commit" },
      { commit_id: "pipeline-commit" },
      { commit_id: "removed" },
      sent,
    ];
    const ledger: Event[] = [
      committed(1, "original", "removed-commit"),
      // Sent from the removed turn: it happened, so History keeps it.
      committed(1, "original", "sent-commit"),
      committed(2, "kept", "kept-commit"),
      // A later read in the removed turn does not move a kept commit.
      committed(3, "original", "kept-commit"),
      {
        ...meta(4, "branch", "rerun"),
        type: "branch",
        kind: "regenerate",
        target_message_key: "saved-user",
        user_message_key: "saved-user",
        content: "Base",
        removed_message_keys: ["saved-user"],
        removed_turn_ids: ["original"],
      } as Event,
    ];
    expect(conversationCommits(commits, ledger)).toEqual([
      { commit_id: "kept-commit" },
      { commit_id: "pipeline-commit" },
      { commit_id: "removed" },
      sent,
    ]);
    expect(conversationCommits(commits, ledger.slice(0, 3))).toBe(commits);
  });

  it("keeps the removed turn's steps behind a sent commit for the panel only", () => {
    const stage = (sequence: number, id: number, label: string): Event => ({
      ...meta(sequence, "message", "original"),
      type: "message",
      sender: "agent",
      content: "",
      tool_name: "evm_stage_tx",
      tool_result: [
        "evm_stage_tx",
        JSON.stringify({ pending_tx_id: id, chain_id: 8453, label }),
      ],
    });
    const ledger: Event[] = [
      stage(1, 1, "Aave withdraw"),
      stage(2, 2, "Never sent"),
      committed(3, "original", "sent-commit"),
      {
        ...meta(4, "branch", "rerun"),
        type: "branch",
        kind: "regenerate",
        target_message_key: "saved-user",
        user_message_key: "saved-user",
        content: "Base",
        removed_message_keys: ["saved-user"],
        removed_turn_ids: ["original"],
      } as Event,
    ];
    const sent = {
      commit_id: "sent-commit",
      chain_family: "evm",
      stage_id: "evm:1",
      state: "confirmed",
      transaction_id: "0xabc",
    };
    const kept = retainedActivityEvents([sent], ledger);
    expect(kept.map((event) => event.sequence)).toEqual([1, 3]);
    // Nothing went out: nothing is kept.
    expect(
      retainedActivityEvents(
        [{ ...sent, state: "rejected", transaction_id: null }],
        ledger,
      ),
    ).toEqual([]);
  });

  it("shows a wallet callback's answer once when its live draft outlives it", () => {
    const turn = "broadcast-terminal:0xabc";
    const events: Event[] = [
      {
        ...meta(1, "message", "root"),
        type: "message",
        sender: "user",
        message_key: "user",
        content: "withdraw",
      },
      {
        ...meta(2, "message", turn),
        type: "message",
        sender: "agent",
        message_key: `${turn}:response`,
        content: "Withdrew 0.1 USDC.",
        is_streaming: false,
      },
    ];
    const draft = {
      ...meta(3, "message", turn),
      type: "message" as const,
      event_id: `live:${turn}:trace:0`,
      sender: "agent" as const,
      message_key: `${turn}:trace:0`,
      content: "Withdrew 0.1 USDC.",
      is_streaming: true,
    };
    const text = JSON.stringify(
      projectRuntimeMessages(events, undefined, [draft]),
    );
    expect(text.split("Withdrew 0.1 USDC.").length - 1).toBe(1);
    // The callback turn's first draft key is `:draft:<id>`; it is promoted
    // to `:response` too and must not stay beside it.
    const first = {
      ...draft,
      event_id: `live:${turn}:draft:9f`,
      message_key: `${turn}:draft:9f`,
    };
    const again = JSON.stringify(
      projectRuntimeMessages(events, undefined, [first]),
    );
    expect(again.split("Withdrew 0.1 USDC.").length - 1).toBe(1);
  });
});

it("preserves a background completion outside a turn during live projection and replay", () => {
  const report: Event = {
    ...meta(1, "spawned_thread_completed", null),
    type: "spawned_thread_completed",
    child_thread_id: "child",
    origin_thread_id: "origin",
    agent: "main",
    cron_job_id: "job",
    completed: false,
    final_text: null,
  };
  const messages = projectRuntimeMessages([report]);
  expect(messages).toEqual(projectAssistantMessages([report]));
  expect(messages).toMatchObject([
    {
      role: "assistant",
      content: "Run failed",
      metadata: { custom: { aomiReport: report } },
    },
  ]);
});

it("recovers a durable completed report after reloading an origin chat with prior turns", () => {
  const report: Event = {
    ...meta(4, "spawned_thread_completed", null),
    type: "spawned_thread_completed",
    child_thread_id: "child-reloaded",
    origin_thread_id: "origin",
    agent: "main",
    cron_job_id: "job",
    completed: true,
    final_text: "ETH crossed $4,000",
  };
  const history: Event[] = [
    {
      ...meta(1, "message", "turn-1"),
      type: "message",
      sender: "user",
      message_key: "u-1",
      content: "Watch ETH price",
    },
    {
      ...meta(2, "message", "turn-1"),
      type: "message",
      sender: "agent",
      message_key: "a-1",
      content: "Scheduled your watch.",
    },
    {
      ...meta(3, "turn_state_changed", "turn-1"),
      type: "turn_state_changed",
      state: "complete",
    },
    report,
  ];
  const reloaded = projectRuntimeMessages(history);
  expect(reloaded).toEqual(projectAssistantMessages(history));
  expect(reloaded).toHaveLength(3);
  expect(reloaded[0]).toMatchObject({
    role: "user",
    content: [{ type: "text", text: "Watch ETH price" }],
  });
  expect(reloaded[1]).toMatchObject({
    id: "turn:turn-1",
    role: "assistant",
    content: [{ type: "text", text: "Scheduled your watch." }],
  });
  expect(reloaded[2]).toMatchObject({
    id: "event-4",
    role: "assistant",
    content: "ETH crossed $4,000",
    metadata: { custom: { aomiReport: report } },
  });
});

it("keeps onboarding with the completed response across stream, replay and replacement", () => {
  const onboarding: MessageEvent["onboarding"] = {
    facts: [],
    result: {
      headline: "No matching event",
      status: "blocked",
      action: {
        kind: "explore",
        label: "Compare events",
        gate: "guest",
        target: "conversation",
      },
    },
  };
  const reply: MessageEvent = {
    ...meta(2, "message", "original"),
    type: "message",
    sender: "agent",
    content: "Different dates.",
    message_key: "saved-answer",
    onboarding,
  };
  const summary = (events: Event[]) =>
    projectRuntimeMessages(events).at(-1)?.metadata?.custom?.aomiOnboarding;
  expect(summary([reply])).toBeUndefined();
  expect(
    summary([{ ...reply, is_streaming: true }, edited[2]!]),
  ).toBeUndefined();
  expect(summary([reply, edited[2]!])).toEqual(onboarding);
  expect(
    summary([{ ...reply, is_streaming: true }, reply, edited[2]!]),
  ).toEqual(onboarding);
  expect(summary([reply, edited[1]!, edited[2]!])).toBeUndefined();
});

it("keeps a host admission live before its tool display and stops a late wallet receipt from restarting it", () => {
  const events: Event[] = [
    {
      ...meta(1, "message", "root"),
      type: "message",
      sender: "user",
      content: "Use my account",
    },
    {
      ...meta(2, "commit_admitted", "root"),
      type: "commit_admitted",
      commit_id: "one",
      operation_id: "one",
      wait: "signature",
    },
    {
      ...meta(3, "turn_state_changed", "root"),
      type: "turn_state_changed",
      state: "awaiting_action",
    },
  ];
  const waiting = projectRuntimeMessages(events);
  expect(waiting.map((message) => message.id)).toEqual([
    "aomi-user-0",
    "turn:root",
  ]);
  expect(logicalTurnRunning(events, waiting)).toBe(true);
  events.push(
    {
      ...meta(4, "turn_state_changed", "root"),
      type: "turn_state_changed",
      state: "interrupted",
    },
    {
      ...meta(5, "turn_state_changed", "broadcast-terminal:one"),
      type: "turn_state_changed",
      state: "processing",
    },
  );
  expect(
    logicalTurnRunning(events, projectRuntimeMessages(events), "processing"),
  ).toBe(false);
});

it("links a historical callback by the parent recovered from its host stage", () => {
  const events: Event[] = [
    {
      ...meta(1, "message", "root"),
      type: "message",
      sender: "user",
      content: "Use my account",
    },
    {
      ...meta(2, "message", "root"),
      type: "message",
      sender: "agent",
      content: "Connecting",
    },
    {
      ...meta(3, "turn_state_changed", "root"),
      type: "turn_state_changed",
      state: "complete",
    },
    {
      ...meta(4, "turn_state_changed", "broadcast-terminal:one"),
      type: "turn_state_changed",
      parent_turn_id: "root",
      state: "processing",
    },
    {
      ...meta(5, "message", "broadcast-terminal:one"),
      type: "message",
      sender: "agent",
      content: "Done",
      message_key: "broadcast-terminal:one:response",
    },
    {
      ...meta(6, "turn_state_changed", "broadcast-terminal:one"),
      type: "turn_state_changed",
      state: "complete",
    },
  ];
  const messages = projectRuntimeMessages(events);
  expect(messages).toHaveLength(2);
  expect(messages[1]?.metadata?.custom).toMatchObject({
    aomiContinuationTurnIds: ["broadcast-terminal:one"],
    aomiContinuationTurnStates: { "broadcast-terminal:one": "complete" },
  });
});
