import { describe, expect, it } from "vitest";
import { projectConversationEvents, type Event } from "@aomi-labs/client";

import { selectTaskRuns } from "./task-runs";

const meta = (sequence: number, type: Event["type"]) => ({
  event_id: `event-${sequence}`,
  sequence,
  turn_id: "turn-1",
  occurred_at: 1_735_000_000_000 + sequence,
  type,
});

describe("selectTaskRuns", () => {
  it("keeps a page's own ID and source separate from the parent task ID", () => {
    const runs = selectTaskRuns([
      {
        ...meta(1, "task_activity"),
        type: "task_activity",
        kind: "tool_call",
        call_id: "parent",
        agent_id: "child",
        child_seq: 1,
        tool_name: "read_tool_output",
        tool_call_id: "page",
        source_call_id: "producer",
        args: {},
        result_preview: "clipped…",
      },
    ]);
    expect(runs.child).toMatchObject({
      callId: "parent",
      steps: [{ toolCallId: "page", sourceCallId: "producer" }],
    });
  });

  it("derives task presentation only from concrete ledger events", () => {
    const events: Event[] = [
      {
        ...meta(1, "task_started"),
        type: "task_started",
        call_id: "call-1",
        agent_id: "agent-1",
        label: "Trader",
        agent: "acme/swap",
        resumed: false,
      },
      {
        ...meta(2, "task_phase"),
        type: "task_phase",
        call_id: "call-1",
        agent_id: "agent-1",
        agent: "acme/swap",
        phase: "executing",
        elapsed_ms: 10,
        observed_at_ms: 20,
      },
      {
        ...meta(3, "task_activity"),
        type: "task_activity",
        call_id: "call-1",
        agent_id: "agent-1",
        child_seq: 1,
        kind: "tool_call",
        tool_name: "quote",
        args: { amount: "1" },
        result_preview: "ok",
        display: {
          icon: "glyph:search",
          title: {
            running: "Getting a quote",
            done: "Got a quote",
            source: "host",
          },
          phrase: { verb: "Got", noun: "a quote" },
          tier: 3,
          chips: [{ kind: "text", icon: "glyph:globe", label: "off-chain" }],
        },
      },
      {
        ...meta(4, "task_completed"),
        type: "task_completed",
        call_id: "call-1",
        agent_id: "agent-1",
        status: "completed",
        message: "done",
        staged_count: 1,
        steps: 1,
        duration_ms: 50,
      },
    ];

    expect(selectTaskRuns(events)["agent-1"]).toMatchObject({
      label: "Trader",
      agent: "acme/swap",
      phase: "executing",
      elapsedMs: 10,
      lastActivityAt: 1_735_000_000_003,
      status: "completed",
      message: "done",
      steps: [
        {
          kind: "tool_call",
          toolName: "quote",
          childSeq: 1,
          display: { title: { done: "Got a quote" } },
        },
      ],
    });
  });

  it("keeps the parent tool through child phases and recovers older workflows by call ID", () => {
    const start = {
      ...meta(1, "task_started"),
      type: "task_started",
      call_id: "call-1",
      agent_id: "child",
      label: "Brief",
      agent: "aomi/main",
      resumed: false,
    } as const;
    const runs = selectTaskRuns([
      { ...start, tool_name: "run_workflow" },
      {
        ...meta(2, "task_phase"),
        type: "task_phase",
        call_id: start.call_id,
        agent_id: start.agent_id,
        agent: start.agent,
        phase: "first_activity",
        elapsed_ms: 10,
        observed_at_ms: 20,
      },
    ]);
    expect(runs.child).toMatchObject({
      agent: "aomi/main",
      toolName: "run_workflow",
      status: "running",
    });
    const replay = selectTaskRuns([
      start,
      {
        ...start,
        ...meta(2, "task_started"),
        type: "task_started",
        agent_id: "other",
        call_id: "call-2",
      },
      {
        ...meta(3, "message"),
        type: "message",
        sender: "agent",
        content: "",
        tool_name: "run_workflow",
        tool_call_id: "call-1",
      },
    ]);
    expect(replay.child?.toolName).toBe("run_workflow");
    expect(replay.other?.toolName).toBeUndefined();
  });

  it("reads replayed production events that name the agent app", () => {
    const started = (sequence: number, agent_id: string, app: string): Event =>
      ({
        ...meta(sequence, "task_started"),
        type: "task_started",
        call_id: `call-${sequence}`,
        agent_id,
        label: null,
        app,
        resumed: false,
      }) as unknown as Event;
    const runs = selectTaskRuns([
      started(1, "main-child", "default"),
      started(2, "lend-child", "lend"),
      started(3, "named-child", "acme/lend"),
    ]);
    expect(runs["main-child"]?.agent).toBe("aomi/main");
    expect(runs["lend-child"]?.agent).toBe("lend");
    expect(runs["named-child"]?.agent).toBe("acme/lend");
  });

  it("normalizes epoch-second timestamps so startedAt is comparable to Date.now()", () => {
    // The wire sends occurred_at in epoch seconds. Stored raw, the trace
    // header renders `Date.now() - startedAt` as ~56 years of elapsed time.
    const startedAtSeconds = 1_756_000_000;
    const events: Event[] = [
      {
        ...meta(1, "task_started"),
        occurred_at: startedAtSeconds,
        type: "task_started",
        call_id: "call-1",
        agent_id: "agent-1",
        label: "Trader",
        agent: "acme/swap",
        resumed: false,
      },
    ];

    expect(selectTaskRuns(events)["agent-1"]?.startedAt).toBe(
      startedAtSeconds * 1000,
    );
  });

  it("resets a continued child and ignores late events from its prior invocation", () => {
    const started = (sequence: number, call_id: string): Event => ({
      ...meta(sequence, "task_started"),
      type: "task_started",
      call_id,
      agent_id: "agent-1",
      label: "Trader",
      agent: "acme/swap",
      resumed: sequence > 1,
    });
    const completed = (sequence: number, call_id: string): Event => ({
      ...meta(sequence, "task_completed"),
      type: "task_completed",
      call_id,
      agent_id: "agent-1",
      status: "completed",
      message: "old answer",
      staged_count: 1,
      steps: 1,
      duration_ms: 50,
    });
    const events: Event[] = [
      started(1, "first"),
      completed(2, "first"),
      started(3, "second"),
      completed(4, "first"),
      {
        ...meta(5, "task_activity"),
        type: "task_activity",
        call_id: "first",
        agent_id: "agent-1",
        child_seq: 1,
        kind: "note",
        text: "late old note",
      },
    ];
    const current = selectTaskRuns(events)["agent-1"];
    expect(current).toMatchObject({
      resumed: true,
      callId: "second",
      status: "running",
      steps: [],
    });
    expect(current?.message).toBeUndefined();
    expect(current?.stagedCount).toBeUndefined();
    expect(current?.durationMs).toBeUndefined();
  });

  it("limits turn traces to the current turn while retaining thread activity", () => {
    const events: Event[] = [
      {
        ...meta(1, "task_started"),
        type: "task_started",
        call_id: "old",
        agent_id: "old-child",
        label: "Old",
        agent: "aomi/main",
        resumed: false,
      },
      {
        ...meta(2, "message"),
        type: "message",
        sender: "user",
        turn_id: "turn-2",
        content: "Next request",
      } as Event,
      {
        ...meta(3, "task_started"),
        type: "task_started",
        call_id: "new",
        turn_id: "turn-2",
        agent_id: "new-child",
        label: "New",
        agent: "aomi/main",
        resumed: false,
      },
    ];
    expect(Object.keys(selectTaskRuns(events))).toEqual([
      "old-child",
      "new-child",
    ]);
    expect(Object.keys(selectTaskRuns(events, "turn"))).toEqual(["new-child"]);
  });

  it("leaves out the runs of turns an Edit or Rerun replaced", () => {
    const events: Event[] = [
      {
        ...meta(1, "message"),
        type: "message",
        sender: "user",
        message_key: "turn-1:user",
        content: "Swap on Arc",
      },
      {
        ...meta(2, "task_started"),
        type: "task_started",
        call_id: "old",
        agent_id: "old-child",
        label: "Old",
        agent: "aomi/main",
        resumed: false,
      },
      {
        ...meta(3, "branch"),
        type: "branch",
        turn_id: "turn-2",
        kind: "edit",
        target_message_key: "turn-1:user",
        user_message_key: "turn-1:user",
        content: "Swap on Base",
        removed_message_keys: ["turn-1:user"],
        removed_turn_ids: ["turn-1"],
      },
      {
        ...meta(4, "message"),
        type: "message",
        sender: "user",
        turn_id: "turn-2",
        message_key: "turn-2:user",
        content: "Swap on Base",
      },
      {
        ...meta(5, "task_started"),
        type: "task_started",
        call_id: "new",
        turn_id: "turn-2",
        agent_id: "new-child",
        label: "New",
        agent: "aomi/main",
        resumed: false,
      },
    ];
    const visible = projectConversationEvents(events);
    expect(Object.keys(selectTaskRuns(visible))).toEqual(["new-child"]);
    expect(Object.keys(selectTaskRuns(visible, "turn"))).toEqual(["new-child"]);
  });
});

it("keeps ad hoc code out of the sidecar and updates each workflow step in place", () => {
  const step = (idx: number, seq: number, ok?: boolean): Event => ({
    ...meta(seq, "task_activity"),
    type: "task_activity",
    kind: "code",
    parent_tool: "run_workflow",
    agent_id: "workflow",
    call_id: "run",
    child_seq: seq,
    tool_name: "evm_call",
    step_index: idx,
    ok,
  });
  const code = { ...step(0, 0), parent_tool: "run_code" } as Event;
  expect(selectTaskRuns([code])).toEqual({});
  const result = selectTaskRuns([
    step(0, 1),
    step(1, 2),
    step(1, 3, true),
    step(0, 4, false),
    step(1, 2),
  ]);
  expect(result.workflow).toMatchObject({
    toolName: "run_workflow",
    steps: [
      { childSeq: 1, running: false, failed: true },
      { childSeq: 2, running: false, failed: false },
    ],
  });
});

it("keeps script status out of the workflow transcript", () => {
  const ids = { call_id: "run", agent_id: "workflow" };
  const result = selectTaskRuns([
    {
      ...meta(1, "task_started"),
      ...ids,
      type: "task_started",
      agent: "program",
      label: "Deposit",
      tool_name: "run_workflow",
      resumed: false,
    },
    {
      ...meta(2, "task_completed"),
      ...ids,
      type: "task_completed",
      status: "completed",
      message: "Program complete",
      staged_count: 0,
      steps: 3,
      duration_ms: 36,
    },
  ]);
  expect(result.workflow.status).toBe("completed");
  expect(result.workflow.message).toBeUndefined();
});
