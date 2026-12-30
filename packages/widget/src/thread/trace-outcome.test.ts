import { describe, expect, it } from "vitest";
import type { Display, Event } from "@aomi-labs/client";
import type { TaskRunState } from "@aomi-labs/react";
import { buildTraceItems } from "@aomi-labs/client/trace";
import { step } from "@/test/trace-fixtures";
import type { DisplayToolPart } from "./trace-burst";
import { traceSucceeded } from "./trace-outcome";

const items = (toolName: string, result: unknown) =>
  buildTraceItems<DisplayToolPart, TaskRunState>(
    [
      {
        type: "tool-call",
        toolCallId: "call",
        toolName,
        args: {},
        argsText: "{}",
        result,
      },
    ],
    [],
  );
type Commit = NonNullable<
  Parameters<typeof traceSucceeded>[0]["commits"]
>[number];
const commit = (patch: Partial<Commit>): Commit =>
  ({
    commit_id: "commit",
    stage_id: "evm:1",
    chain_family: "evm",
    state: "expired",
    batch: null,
    ...patch,
  }) as Commit;
const evm = items("stage_tx", { pending_tx_id: 1, chain_id: 8453 });
const svm = items("stage_tx", { pending_tx_id: 1, cluster: "mainnet-beta" });

describe("traceSucceeded", () => {
  it("fails on a failed step, read or child", () => {
    expect(traceSucceeded({ items: items("quote", { ok: true }) })).toBe(true);
    for (const tool of ["quote", "read_tool_output", "task"])
      expect(
        traceSucceeded({
          items: items(tool, { error: "expired", status: "failed" }),
        }),
      ).toBe(false);
  });

  it("keeps failed actions prominent after a later lookup", () => {
    const call = (
      toolName: string,
      icon: Display["icon"],
      ok: boolean,
    ): DisplayToolPart => ({
      type: "tool-call" as const,
      toolCallId: `${toolName}-${ok}`,
      toolName,
      args: {},
      argsText: "{}",
      display: step("Read", toolName, { icon, quiet: toolName === "ask_user" }),
      result: ok ? { ok } : { error: "expired", status: "failed" },
    });
    const done = (...parts: DisplayToolPart[]) =>
      traceSucceeded({
        items: buildTraceItems<DisplayToolPart, TaskRunState>(parts, []),
      });
    const failed = call("web_fetch", "glyph:globe", false);
    const read = call("price_history", "glyph:search", true);
    expect(done(failed, read)).toBe(true);
    expect(done(failed)).toBe(false);
    expect(done(read, failed)).toBe(false);
    expect(done(call("commit_tx", "glyph:sign", false), read)).toBe(false);
    // A failed package action can borrow a lookup's icon.
    expect(done(call("place_order", "glyph:search", false), read)).toBe(false);
    expect(done(failed, call("ask_user", "glyph:search", true))).toBe(false);
  });

  it("waits for the transactions it staged, in their own chain family", () => {
    const solana = commit({ stage_id: "svm:1", chain_family: "svm" });
    expect(traceSucceeded({ items: evm, commits: [commit({})] })).toBe(false);
    expect(traceSucceeded({ items: evm, commits: [solana] })).toBe(true);
    expect(traceSucceeded({ items: svm, commits: [solana] })).toBe(false);
    expect(traceSucceeded({ items: svm, commits: [commit({})] })).toBe(true);
    expect(
      traceSucceeded({ items: evm, commits: [commit({ state: "confirmed" })] }),
    ).toBe(true);
  });

  it("reads a serialized result, and matches either family when none is named", () => {
    const bare = items("stage_tx", JSON.stringify({ pending_tx_id: 1 }));
    expect(traceSucceeded({ items: bare, commits: [commit({})] })).toBe(false);
    expect(
      traceSucceeded({
        items: bare,
        commits: [commit({ stage_id: "svm:1", chain_family: "svm" })],
      }),
    ).toBe(false);
  });

  it("matches Solana instructions, alone or bundled into one transaction", () => {
    const staged = items("svm_stage_ix", {
      cluster: "mainnet-beta",
      instructions: [{ pending_ix_id: 2 }, { pending_ix_id: 3 }],
    });
    const solana = (stage_id: string) =>
      traceSucceeded({
        items: staged,
        commits: [commit({ stage_id, chain_family: "svm" })],
      });
    expect(solana("svm:3")).toBe(false);
    expect(solana("svm:1,2,3")).toBe(false);
    expect(solana("svm:4,12")).toBe(true);
    expect(solana("evm:2")).toBe(true);
  });

  it("counts an unconfirmed batch and a rejection only in its own turn", () => {
    const batch = commit({
      stage_id: "evm:9",
      batch: { batch_id: "pair" } as Commit["batch"],
    });
    const rejected = [
      { type: "action", state: "rejected", turn_id: "turn-1" },
    ] as unknown as Event[];
    expect(
      traceSucceeded({
        items: evm,
        commits: [batch],
        turnIds: ["broadcast-terminal:pair"],
      }),
    ).toBe(false);
    expect(
      traceSucceeded({ items: evm, commits: [batch], turnIds: ["turn-1"] }),
    ).toBe(true);
    expect(
      traceSucceeded({ items: evm, events: rejected, turnIds: ["turn-1"] }),
    ).toBe(false);
    expect(
      traceSucceeded({ items: evm, events: rejected, turnIds: ["turn-2"] }),
    ).toBe(true);
  });
});
