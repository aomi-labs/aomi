import { describe, expect, it } from "vitest";

import type { Event } from "../agent/types";
import {
  buildTraceItems,
  isFailedResult,
  isFinished,
  traceFromEvents,
} from "./items";
import { readOutputDetail } from "./read-output";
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

it("reconciles live program steps with the single persisted program call", () => {
  const program = { ...run(), agentId: "program:call-1" };
  const part = {
    type: "tool-call" as const,
    argsText: "{}",
    args: {},
    toolName: "run_program",
    toolCallId: program.callId,
    result: { agent_id: program.agentId, steps: [{ tool: "read", ok: true }] },
  };
  expect(buildTraceItems([part], [program])).toMatchObject([
    { kind: "agent", agentId: program.agentId, run: program, tool: part },
  ]);
  expect(buildTraceItems([part], [])).toMatchObject([
    { kind: "agent", agentId: program.agentId, tool: part },
  ]);
});
