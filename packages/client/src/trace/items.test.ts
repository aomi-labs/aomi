import { describe, expect, it } from "vitest";

import type { Event } from "../agent/types";
import {
  buildTraceItems,
  isFailedResult,
  isFinished,
  traceFromEvents,
} from "./items";
import { readOutputDetail } from "./read-output";
import { traceSegments } from "./segments";
import type { TraceToolPart } from "./types";

type Run = {
  agentId: string;
  callId: string;
  status: string;
  message?: string;
};

const run = (): Run => ({
  agentId: "task-agent:9f2c1a2b3c4d",
  callId: "call-1",
  status: "running",
});

describe("delegated runs", () => {
  it("keeps a failed delegation at its transcript position after recovery", () => {
    const failedRun: Run = {
      ...run(),
      status: "failed",
      message: "LI.FI route was unavailable",
    };
    const delegatedTask = {
      type: "tool-call" as const,
      argsText: "{}",
      toolCallId: failedRun.callId,
      toolName: "task",
      args: { label: "Prepare swap", agent: "default", prompt: "Swap" },
      result: { status: "failed" },
    } satisfies TraceToolPart;
    const recoveredCommit = {
      type: "tool-call" as const,
      argsText: "{}",
      toolCallId: "call-2",
      toolName: "commit",
      args: {},
      result: { status: "completed" },
    } satisfies TraceToolPart;

    const items = buildTraceItems(
      [delegatedTask, recoveredCommit],
      [failedRun],
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      kind: "agent",
      agentId: failedRun.agentId,
      run: failedRun,
      tool: delegatedTask,
    });
    expect(items[1]).toMatchObject({
      kind: "tool",
      tool: recoveredCommit,
    });
  });

  it("does not attach a different invocation by agent id alone", () => {
    const failedRun: Run = {
      ...run(),
      status: "failed",
      message: "child failed",
    };
    const delegatedTask = {
      type: "tool-call" as const,
      argsText: "{}",
      toolCallId: "inline:unrelated",
      toolName: "task",
      args: {},
      result: {
        error: { agent_id: failedRun.agentId, code: "child_turn_failed" },
      },
    } satisfies TraceToolPart;

    const items = buildTraceItems([delegatedTask], [failedRun]);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      kind: "agent",
      agentId: failedRun.agentId,
      run: undefined,
      tool: delegatedTask,
    });
    expect(items[1]).toMatchObject({ kind: "agent", run: failedRun });
  });

  it("expands one batch task part into one reconciled row per child", () => {
    const first: Run = {
      ...run(),
      agentId: "task-agent:first",
      callId: "call-batch:1",
    };
    const second: Run = {
      ...run(),
      agentId: "task-agent:second",
      callId: "call-batch:2",
    };
    const delegatedTask = {
      type: "tool-call" as const,
      argsText: "{}",
      toolCallId: "call-batch",
      toolName: "task",
      args: { tasks: [{ prompt: "one" }, { prompt: "two" }] },
      result: {
        status: "completed",
        results: [
          { agent_id: first.agentId, status: "completed" },
          { agent_id: second.agentId, status: "completed" },
        ],
      },
    } satisfies TraceToolPart;

    const items = buildTraceItems([delegatedTask], [first, second]);

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.kind === "agent" && item.agentId)).toEqual([
      first.agentId,
      second.agentId,
    ]);
  });

  it("keeps repeated child invocations distinct without borrowing the latest state", () => {
    const latest = { ...run(), callId: "second-call" };
    const task = (toolCallId: string): TraceToolPart =>
      ({
        type: "tool-call",
        argsText: "{}",
        toolCallId,
        toolName: "task",
        args: {},
        result: { agent_id: latest.agentId, status: "completed" },
      }) satisfies TraceToolPart;
    const items = buildTraceItems(
      [task("first-call"), task("second-call")],
      [latest],
    );

    expect(items).toHaveLength(2);
    expect(new Set(items.map((item) => item.key)).size).toBe(2);
    expect(items[0]).toMatchObject({ kind: "agent", run: undefined });
    expect(items[1]).toMatchObject({ kind: "agent", run: latest });
  });

  it("preserves every transcript child when only part of a batch is live", () => {
    const latest = { ...run(), agentId: "child-b", callId: "batch:2" };
    const task = {
      type: "tool-call",
      argsText: "{}",
      toolCallId: "batch",
      toolName: "task",
      args: {},
      result: { results: [{ agent_id: "child-a" }, { agent_id: "child-b" }] },
    } satisfies TraceToolPart;
    const items = buildTraceItems([task], [latest]);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ agentId: "child-a", run: undefined });
    expect(items[1]).toMatchObject({ agentId: "child-b", run: latest });
  });

  it("keeps a live child key stable when its transcript arrives", () => {
    const latest = run();
    const task = {
      type: "tool-call",
      argsText: "{}",
      toolCallId: latest.callId,
      toolName: "task",
      args: {},
      result: { agent_id: latest.agentId },
    } satisfies TraceToolPart;
    expect(buildTraceItems([task], [latest])[0]?.key).toBe(
      buildTraceItems([], [latest])[0]?.key,
    );
  });
});

describe("context steps", () => {
  const compacted = {
    type: "tool-call" as const,
    argsText: "{}",
    toolCallId: "context:event-9",
    toolName: "aomi:context",
    args: {
      kind: "compacted",
      published: true,
      tokensBefore: 151_000,
      tokensAfter: 38_000,
      durationMs: 2_400,
    },
    result: {},
  } satisfies TraceToolPart;
  const trimmed = {
    ...compacted,
    toolCallId: "context:event-8",
    args: {
      kind: "trimmed",
      tool: "evm_commit_txs",
      id: "t_cc98",
      bytes: 70_551,
      tokens: 47,
    },
  } satisfies TraceToolPart;

  it("become their own trace rows in place, except a trimmed output", () => {
    const items = buildTraceItems([trimmed, compacted], []);
    expect(items.map((item) => item.kind)).toEqual(["context"]);
  });
});

describe("reading a shortened output", () => {
  const trimmed = {
    type: "tool-call" as const,
    argsText: "{}",
    toolCallId: "context:event-8",
    toolName: "aomi:context",
    args: {
      kind: "trimmed",
      tool: "evm_commit_txs",
      id: "t_cc98",
      bytes: 70,
      tokens: 4,
    },
    result: {},
  } satisfies TraceToolPart;
  const output = JSON.stringify({ commits: [{ id: "c1" }], ok: true });
  const read = (n: number, offset: number, limit: number) => {
    const slice = output.slice(offset, offset + limit);
    const next = offset + slice.length;
    return {
      type: "tool-call" as const,
      toolCallId: `read-${n}`,
      toolName: "read_tool_output",
      args: { id: "t_cc98", offset, limit },
      argsText: JSON.stringify({ id: "t_cc98", offset, limit }),
      result: {
        id: "t_cc98",
        total_chars: output.length,
        offset,
        slice,
        next_offset: next < output.length ? next : null,
        eof: next >= output.length,
      },
    } satisfies TraceToolPart;
  };
  const reads = [read(1, 0, 15), read(2, 15, 15), read(3, 30, 15)];

  it("attaches successful pages to the named producer across intervening calls", () => {
    const producer = {
      type: "tool-call",
      toolName: "evm_commit_txs",
      toolCallId: "origin",
      result: {},
    } as const;
    const pages = reads.map((part) => ({
      ...part,
      result: { ...part.result, source_call_id: "origin" },
    }));
    const failed = {
      ...pages[0],
      toolCallId: "failed",
      result: { source_call_id: "origin", error: "expired" },
    };
    const items = buildTraceItems<TraceToolPart>(
      [producer, { ...producer, toolCallId: "next" }, ...pages, failed],
      [],
    );
    expect(items).toMatchObject([
      { kind: "tool", key: "origin", reads: pages },
      { kind: "tool", key: "next" },
      { kind: "read", parts: [failed] },
    ]);
  });

  it("open to the stitched output instead of the paging envelopes", () => {
    expect(readOutputDetail(reads)).toBe(
      JSON.stringify(JSON.parse(output), null, 2),
    );
    expect(readOutputDetail(reads.slice(0, 1))).toBe(
      '{\n  "commits": [\n    {\n      "i',
    );
  });

  it("keep a finished read without an id on its own row", () => {
    const anonymous = {
      ...reads[1],
      toolCallId: "read-anon",
      args: {},
      argsText: "{}",
      result: { error: "expired" },
    } satisfies TraceToolPart;
    const items = buildTraceItems([trimmed, reads[0], anonymous], []);
    expect(items.map((item) => item.kind)).toEqual(["read", "read"]);
  });
});

describe("traceFromEvents", () => {
  it("groups one turn's events into notes, steps and folded context", () => {
    const base = { turn_id: "turn-1", occurred_at: 1 };
    const events = [
      {
        ...base,
        type: "message",
        sender: "agent",
        event_id: "e1",
        sequence: 1,
        content: "Checking the balance",
      },
      {
        ...base,
        type: "tool_update",
        id: "u1",
        event_id: "e2",
        sequence: 2,
        call_id: "call-a",
        tool_name: "evm_get_account_info",
      },
      {
        ...base,
        type: "tool_complete",
        id: "c1",
        event_id: "e3",
        sequence: 3,
        call_id: "call-a",
        tool_name: "evm_get_account_info",
        result: { balance: "1" },
      },
      {
        ...base,
        type: "tool_output_trimmed",
        event_id: "e4",
        sequence: 4,
        id: "t_1",
        tool: "evm_get_account_info",
        bytes: 9_000,
        tokens: 40,
      },
    ] as unknown as Event[];

    const items = traceFromEvents(events);

    expect(items.map((item) => item.kind)).toEqual(["note", "tool"]);
    expect(items[1]).toMatchObject({
      kind: "tool",
      tool: { toolCallId: "call-a", result: { balance: "1" } },
    });
  });

  it("carries the host's display, kept when a re-delivery has none", () => {
    const base = { turn_id: "turn-1", occurred_at: 1 };
    const display = {
      icon: "token:usdc",
      title: {
        running: "Checking USDC balance",
        done: "Checked USDC balance",
        source: "host",
      },
      tier: 3,
      chips: [
        {
          kind: "chain",
          chain: "eip155:8453",
          label: "Base",
          icon: "chain:eip155:8453",
        },
      ],
    };
    const events = [
      {
        ...base,
        type: "tool_update",
        id: "u1",
        event_id: "e1",
        sequence: 1,
        call_id: "call-a",
        tool_name: "portfolio_read",
        display,
      },
      {
        ...base,
        type: "message",
        sender: "agent",
        event_id: "e2",
        sequence: 2,
        content: "",
        tool_call_id: "call-a",
        tool_name: "portfolio_read",
        tool_result: ["portfolio_read", '{"view":"balance","balance":"1"}'],
      },
      {
        ...base,
        type: "message",
        sender: "agent",
        event_id: "e3",
        sequence: 3,
        content: "",
        tool_call_id: "call-b",
        tool_name: "portfolio_read",
        tool_result: ["portfolio_read", '{"view":"balance","balance":"2"}'],
        display,
      },
    ] as unknown as Event[];

    const tools = traceFromEvents(events).map((item) =>
      item.kind === "tool" ? item.tool : undefined,
    );
    expect(tools).toEqual([
      expect.objectContaining({ toolCallId: "call-a", display }),
      expect.objectContaining({ toolCallId: "call-b", display }),
    ]);
  });

  it("keeps the labels of a step its wallet callback redraws", () => {
    const base = { turn_id: "turn-1", occurred_at: 1 };
    const references = { "out:t1/x0": { entity: "asset:USDC" } };
    const [item] = traceFromEvents([
      {
        ...base,
        type: "message",
        sender: "agent",
        event_id: "e-1",
        sequence: 1,
        content: "",
        tool_call_id: "call-a",
        tool_name: "evm_commit_txs",
        tool_result: ["evm_commit_txs", "{}"],
        display: { title: { done: "Requested" }, chips: [], references },
      },
      {
        ...base,
        turn_id: "callback",
        type: "tool_complete",
        id: "call-a",
        event_id: "e-2",
        sequence: 2,
        tool_name: "evm_commit_txs",
        result: { status: "success" },
        display: { title: { done: "Deposited" }, chips: [] },
      },
    ] as unknown as Event[]);
    expect(item).toMatchObject({
      tool: { display: { title: { done: "Deposited" }, references } },
    });
  });

  it("keeps a call running until it completes, also when paging a saved output", () => {
    const base = { turn_id: "turn-1", occurred_at: 1 };
    const update = (call: string, tool: string, sequence: number) => ({
      ...base,
      type: "tool_update",
      id: `u-${sequence}`,
      event_id: `e-${sequence}`,
      sequence,
      call_id: call,
      tool_name: tool,
      result: { status: "working" },
    });
    const complete = (call: string, tool: string, sequence: number) => ({
      ...update(call, tool, sequence),
      type: "tool_complete",
      result: { balance: "1" },
    });
    const updated = [
      update("call-a", "evm_get_account_info", 1),
      update("call-r", "read_tool_output", 2),
    ] as unknown as Event[];
    const running = traceFromEvents(updated);
    expect(running[0]).toMatchObject({ tool: { running: true } });
    expect(isFinished((running[0] as { tool: TraceToolPart }).tool)).toBe(
      false,
    );
    expect(
      (running[1] as { parts: TraceToolPart[] }).parts.every(isFinished),
    ).toBe(false);

    const done = traceFromEvents([
      ...updated,
      complete("call-a", "evm_get_account_info", 3),
      complete("call-r", "read_tool_output", 4),
    ] as unknown as Event[]);
    expect(isFinished((done[0] as { tool: TraceToolPart }).tool)).toBe(true);
    expect(
      (done[1] as { parts: TraceToolPart[] }).parts.every(isFinished),
    ).toBe(true);
  });
});

describe("isFailedResult", () => {
  it("reads an error object, also serialized or clipped", () => {
    expect(isFailedResult({ error: "unavailable" })).toBe(true);
    expect(isFailedResult({ is_error: true })).toBe(true);
    expect(isFailedResult('{"error":"unavailable"}')).toBe(true);
    expect(isFailedResult('{"error":"unavail')).toBe(true);
    expect(isFailedResult({ ok: true, error: null })).toBe(false);
    expect(isFailedResult('{"error":null,"logs":[]}')).toBe(false);
    expect(isFailedResult("error: plain text")).toBe(false);
    expect(isFailedResult(undefined)).toBe(false);
  });

  it("RV-WIDGET2 A10: a clipped preview with a spaced null or false is no error", () => {
    expect(isFailedResult('{"is_error": false,"data":"abc')).toBe(false);
    expect(isFailedResult('{"error": null,"data":"abc')).toBe(false);
    expect(isFailedResult('{"error" :  false,"data":"abc')).toBe(false);
    expect(isFailedResult('{"is_error": "no","data":"abc')).toBe(false);
    expect(isFailedResult('{"is_error": true,"data":"abc')).toBe(true);
    expect(isFailedResult('{"error": "rpc down","data":"abc')).toBe(true);
  });
});

describe("code tool calls", () => {
  const phase = (index: number, ok?: boolean): Event => ({
    type: "task_activity",
    kind: "code",
    parent_tool: "run_code",
    topic: "Checked balances",
    tool_name: "evm_call",
    call_id: "read",
    agent_id: "code:read",
    step_index: index,
    child_seq: index + (ok === undefined ? 0 : 2),
    display: {
      icon: "glyph:read",
      chips: [],
      title: {
        done: "Read reserve",
        running: "Reading reserve",
        source: "host",
      },
      phrase: { verb: "Read", noun: "reserve" },
      tier: 2,
    },
    ok,
    event_id: String(index),
    turn_id: "turn",
    sequence: index,
    occurred_at: 100,
  });
  const result = (failed = false): Event =>
    ({
      type: "message",
      sender: "agent",
      tool_call_id: "read",
      tool_name: "run_code",
      content: "",
      tool_result: [
        "Checked balances",
        JSON.stringify(
          failed
            ? { error: { code: "program_check_failed" } }
            : { status: "completed" },
        ),
      ],
      event_id: "reply",
      sequence: 5,
      turn_id: "turn",
      occurred_at: 101,
    }) as Event;

  const rejected = (id: string, value: unknown) =>
    ({
      ...result(true),
      tool_call_id: id,
      event_id: id,
      sequence: 0,
      tool_result: ["Checked data", JSON.stringify(value)],
    }) as Event;
  const draft = { error: { code: "invalid_program", phase: "draft" } };

  it("never shows a draft, even before a retry or when the turn stops", () => {
    const start = {
      type: "tool_update",
      tool_name: "run_code",
      call_id: "bad",
      id: "p",
    } as Event;
    const prefix = [start, rejected("bad", draft), rejected("bad2", draft)];
    for (let i = 1; i <= prefix.length; i++)
      expect(traceFromEvents(prefix.slice(0, i))).toEqual([]);
    for (const ok of [undefined, true, false])
      expect(traceFromEvents([...prefix, phase(1, ok)])).toMatchObject([
        { key: "code:read:1" },
      ]);
    expect(traceFromEvents([...prefix, result(false)])).toEqual([]);
  });

  it("shows the tools a script called, never the script", () => {
    for (const value of [
      { status: "completed" },
      { steps: [], staged_count: 1 },
      { error: { code: "timeout" } },
      { error: { code: "invalid_program" } },
      { error: { code: "program_check_failed" }, steps: [{ ok: false }] },
    ]) {
      const script = rejected("read", value);
      expect(traceFromEvents([script])).toEqual([]);
      expect(traceFromEvents([phase(1, true), script])).toMatchObject([
        { key: "code:read:1" },
      ]);
    }
  });

  it("says when a script threw prepared transactions away, without its code", () => {
    for (const value of [
      { error: { code: "program_drafts_discarded" } },
      { ...draft, step_discarded: [{ ids: [1] }] },
      { status: "completed", step_discarded: [{ ids: [1] }] },
    ]) {
      const [step, discard] = traceFromEvents([
        phase(1, false),
        {
          ...rejected("read", value),
          tool_arguments: { code: "await tools.evm_stage_tx()" },
        } as Event,
      ]);
      expect(step).toMatchObject({ key: "code:read:1" });
      expect(discard).toMatchObject({
        key: "read",
        tool: {
          display: { title: { done: "Prepared transactions were discarded" } },
        },
      });
      expect(JSON.stringify(discard)).not.toMatch(
        /evm_stage_tx|step_discarded/,
      );
    }
  });

  it("ignores delayed parent progress after a finished calculation", () => {
    const late = {
      type: "tool_update",
      tool_name: "run_code",
      call_id: "read",
      id: "p",
    } as Event;
    expect(traceFromEvents([result(false), late])).toEqual(
      traceFromEvents([result(false)]),
    );
  });

  it("keeps the previous group stable as live prose is persisted before its code result", () => {
    const previous = { ...phase(0, true), call_id: "previous" } as Event;
    const intro = {
      type: "message",
      sender: "agent",
      content: "I'll check the reserve.",
      event_id: "intro",
      sequence: 4,
      turn_id: "turn",
      occurred_at: 101,
    } as Event;
    const calls = [phase(0, true), phase(1, false)];
    for (const events of [
      [previous, intro, ...calls],
      [previous, ...calls, intro],
      [previous, ...calls, intro, result(true)],
    ]) {
      expect(traceSegments(traceFromEvents(events))).toMatchObject([
        { items: [{ tool: { codeCallId: "previous" } }] },
        { kind: "text", text: "I'll check the reserve." },
        { items: [{ key: "code:read:0" }, { key: "code:read:1" }] },
      ]);
    }
  });

  it("groups direct and coded calls across invocations until the assistant speaks", () => {
    const rows = traceFromEvents([phase(0, true), phase(1, true), result()]);
    const segments = traceSegments([
      {
        kind: "tool" as const,
        key: "first",
        tool: {
          type: "tool-call" as const,
          toolName: "portfolio_read",
          toolCallId: "before",
        },
      },
      ...rows,
      ...traceFromEvents([{ ...phase(0, true), call_id: "next" } as Event]),
      { kind: "note", key: "message", text: "I'll prepare the deposit." },
      ...traceFromEvents([{ ...phase(1, true), call_id: "next" } as Event]),
    ]);
    expect(segments).toMatchObject([
      {
        items: [
          { key: "first" },
          { tool: { codeTopic: "Checked balances" } },
          { tool: { codeCallId: "read" } },
          { tool: { codeCallId: "next" } },
        ],
      },
      { kind: "text", key: "message" },
      { items: [{ tool: { codeCallId: "next" } }] },
    ]);
  });

  it("uses the ordinary tool rows live and on replay, without a second wrapper", () => {
    const live = [phase(0), phase(1)];
    expect(traceFromEvents(live)).toMatchObject([
      { kind: "tool", tool: { running: true, toolName: "evm_call" } },
      { kind: "tool", tool: { running: true, toolName: "evm_call" } },
    ]);
    const replay = [...live, phase(1, true), phase(0, true), ...live, result()];
    expect(traceFromEvents(replay)).toMatchObject([
      {
        key: "code:read:0",
        tool: { running: false, display: { icon: "glyph:read" } },
      },
      { key: "code:read:1", tool: { running: false } },
    ]);
  });

  it("waits for the whole program before naming the group", () => {
    const calls = [phase(0, true), phase(1, true)];
    for (const tail of [[], [phase(2)], [result(true)]]) {
      expect(traceFromEvents([...calls, ...tail])[0]).toMatchObject({
        tool: { codeTopic: undefined },
      });
    }
    expect(traceFromEvents([...calls, result()])[0]).toMatchObject({
      tool: { codeTopic: "Checked balances" },
    });
  });
});
