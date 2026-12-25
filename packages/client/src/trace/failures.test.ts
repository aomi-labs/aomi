import { describe, expect, it } from "vitest";
import { leadOf, settleFailures } from "./failures";
import { buildTraceItems } from "./items";
import { chipLabel, pairMoves, type StepView } from "./rows";
import type { Display, DisplayChip, TraceToolPart } from "./types";

const BASE: DisplayChip = {
  kind: "chain",
  chain: "eip155:8453",
  label: "Base",
  icon: "chain:eip155:8453",
};
const failedChip = (label = "Failed"): DisplayChip => ({
  kind: "status",
  status: "failed",
  label,
  icon: "glyph:x",
});
const display = (done: string, chips: DisplayChip[], tier = 2): Display => ({
  tier,
  icon: "glyph:contract-read",
  title: { running: `${done}…`, done },
  chips,
});
const call = (
  id: string,
  shown: Display,
  extra: Partial<TraceToolPart> = {},
): TraceToolPart => ({
  type: "tool-call",
  toolCallId: id,
  toolName: "view",
  argsText: JSON.stringify({ id }),
  result: {},
  display: shown,
  ...extra,
});
const fold = (...parts: TraceToolPart[]) =>
  buildTraceItems(parts, []).map((item) =>
    item.kind === "tool"
      ? [item.key, item.tool.toolCallId, item.tries]
      : [item.key],
  );

describe("foldRetries", () => {
  const bad = display("Checked reserve", [BASE, failedChip()]);
  const good = display("Checked reserve", [BASE]);

  it("makes a failed try and its retry one step, however many it took", () => {
    expect(fold(call("1", bad), call("2", bad), call("3", good))).toEqual([
      ["1", "3", 3],
    ]);
  });

  it("puts the step where the retry is once other work came between", () => {
    expect(
      fold(
        call("1", bad),
        call("2", display("Found pool", [BASE])),
        call("3", good),
      ),
    ).toEqual([
      ["2", "2", undefined],
      ["3", "3", 2],
    ]);
  });

  it("carries on while the retry is still running", () => {
    expect(
      fold(call("1", bad), call("2", good, { result: undefined })),
    ).toEqual([["1", "2", 2]]);
  });

  it("keeps a failure about something else", () => {
    const other = { ...BASE, chain: "eip155:1", label: "Ethereum" };
    expect(
      fold(call("1", bad), call("2", display("Checked reserve", [other]))),
    ).toHaveLength(2);
    // Nothing says what the first one was about.
    const vague = display("Checked reserve", [failedChip()]);
    expect(fold(call("1", vague), call("2", good))).toHaveLength(2);
  });

  it("keeps a transaction that went wrong", () => {
    const reverted = display("Checked reserve", [BASE, failedChip("Reverted")]);
    expect(fold(call("1", reverted), call("2", good))).toHaveLength(2);
    const sign = { ...bad, icon: "glyph:sign" as const };
    expect(fold(call("1", sign), call("2", good))).toHaveLength(2);
  });
});

describe("settleFailures", () => {
  const step = (
    shown: Display,
    outcome: StepView["outcome"] = "success",
    tool?: string,
  ) => ({
    view: {
      tool,
      icon: shown.icon,
      title: shown.title.done,
      chips: shown.chips,
      quiet: false,
      done: true,
      outcome,
      display: shown,
    } satisfies StepView,
  });
  const read = step(
    display("Checked pool", [BASE, failedChip()]),
    "failed",
    "evm_call",
  );
  const action = step(
    display("Prepared swap", [BASE, failedChip()], 1),
    "failed",
  );
  const ok = step(display("Found route", [BASE]));
  const seen = (...args: Parameters<typeof settleFailures>) =>
    settleFailures(...args).map(({ view }) => [
      view.title,
      view.done,
      view.note ?? view.outcome,
    ]);

  it("keeps working on the step the turn is on", () => {
    expect(seen([ok, read], { running: true })).toEqual([
      ["Found route", true, "success"],
      ["Checked pool…", false, "success"],
    ]);
  });

  it("keeps what failed quiet while the turn may still make it good", () => {
    expect(seen([action, read, ok], { running: true })).toEqual([
      ["Prepared swap", true, "failed"],
      ["Checked pool", true, "No result"],
      ["Found route", true, "success"],
    ]);
  });

  it("then says which reads were done without, and what failed", () => {
    expect(seen([action, read, ok])).toEqual([
      ["Prepared swap", true, "failed"],
      ["Checked pool", true, "No result"],
      ["Found route", true, "success"],
    ]);
    expect(seen([read])).toEqual([["Checked pool", true, "failed"]]);
    expect(seen([read], { recovered: true })).toEqual([
      ["Checked pool", true, "No result"],
    ]);
  });

  it("always shows and leads with a transaction that went wrong", () => {
    const reverted = step(
      display("Sent swap", [BASE, failedChip("Reverted")], 1),
      "failed",
    );
    const steps = settleFailures([reverted, ok], { running: true });
    expect(steps[0]).toBe(reverted);
    expect(leadOf(steps, ({ view }) => view)).toBe(reverted);
    expect(leadOf([ok, action], ({ view }) => view)).toBe(action);
  });
});

describe("something that was to be saved", () => {
  const step = (
    icon: Display["icon"],
    tool: string,
    done: string,
    label?: string,
  ) => {
    const shown = {
      ...display(done, label ? [failedChip(label)] : [BASE], 3),
      icon,
    };
    return {
      view: {
        icon,
        tool,
        title: done,
        chips: shown.chips,
        quiet: false,
        done: true,
        outcome: label ? "failed" : "success",
        display: shown,
      } satisfies StepView,
    };
  };
  const lost = step(
    "glyph:clock",
    "save_schedule",
    "Couldn’t save schedule",
    "Failed",
  );
  const saved = step("glyph:clock", "save_schedule", "Saved schedule");
  const read = step("glyph:coins", "portfolio_read", "Checked balance");
  const lead = (...steps: { view: StepView }[]) =>
    leadOf(settleFailures(steps), ({ view }) => view)!.view.title;

  it("leads when it never was, whatever worked around it", () => {
    expect(lead(lost, read)).toBe("Couldn’t save schedule");
  });

  it("goes quiet once a later try made it", () => {
    expect(lead(lost, saved)).toBe("Saved schedule");
  });

  it("still leads when what was saved later is another workflow", () => {
    const save = (done: string, name: string, label?: string) => {
      const made = step("glyph:workflow", "save_workflow", done, label);
      made.view.display.chips.push({
        kind: "text",
        icon: "glyph:workflow",
        label: name,
      });
      return made;
    };
    const failed = save("Couldn’t save workflow", "Rebalance", "Failed");
    expect(lead(failed, save("Saved workflow", "Rebalance"))).toBe(
      "Saved workflow",
    );
    expect(lead(failed, save("Saved workflow", "Morning brief"))).toBe(
      "Couldn’t save workflow",
    );
  });
});

describe("pairMoves", () => {
  const amount = (label: string, direction?: "in" | "out"): DisplayChip => ({
    kind: "amount",
    chain: "eip155:8453",
    amount: label.replace(/[^\d.]/g, ""),
    label,
    icon: "glyph:coins",
    vouched: true,
    symbol: label.split(" ")[1]!,
    ...(direction && { direction }),
  });
  const words = (chips: DisplayChip[]) =>
    pairMoves(chips).map((pill) =>
      "kind" in pill ? chipLabel(pill) : pill.map(chipLabel).join(" > "),
    );

  it("joins one amount out and one in, and drops the same amount asked for", () => {
    expect(
      words([
        BASE,
        amount("5 USDC"),
        amount("−5 USDC", "out"),
        amount("+5 aUSDC", "in"),
        failedChip(),
      ]),
    ).toEqual(["Base", "−5 USDC > +5 aUSDC", "Failed"]);
  });

  it("leaves a single move, or several, as they are", () => {
    const one = [BASE, amount("−5 USDC", "out")];
    expect(pairMoves(one)).toEqual(one);
    const pool = [
      amount("−5 USDC", "out"),
      amount("−1 ETH", "out"),
      amount("+2 LP", "in"),
    ];
    expect(pairMoves(pool)).toEqual(pool);
  });
});
