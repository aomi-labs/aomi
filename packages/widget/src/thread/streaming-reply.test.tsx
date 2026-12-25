import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { closeFrame } from "@aomi-labs/client/trace";
import { replyFrame, useStreamingReply } from "./streaming-reply";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("motion/react", () => ({ useReducedMotion: () => motion.reduced }));

afterEach(() => {
  motion.reduced = false;
  vi.useRealTimers();
});

it.each([
  "{{prompt:Compare yields|Compare USDC yields on Base}}",
  "{{wallet:w_example}}",
  "{{chain:eip155:8453}}",
  "{{asset:USDC}}",
  "{{out:t1/in}}",
  "{{tx:eip155:8453/0x" + "a".repeat(64) + "}}",
  "[swap](https://basescan.org/tx/0x" + "a".repeat(64) + ")",
  "[nested [label]](https://example.org/a_(b))",
  "[escaped \\]](https://example.org/foo\\))",
  "🪙",
])("keeps every split of %s out of visible frames", (unit) => {
  const before = "See ";
  for (let split = 1; split < unit.length; split++) {
    const partial = before + unit.slice(0, split);
    expect(replyFrame(partial, 0, Infinity)).toBe(before);
  }
  expect(replyFrame(before + unit + ".", before.length, 1)).toBe(before + unit);
});

it("waits for the end of bare URLs and bounds ambiguous input", () => {
  const url = "https://basescan.org/tx/0x" + "b".repeat(64);
  expect(replyFrame("See " + url, 0, Infinity)).toBe("See ");
  expect(replyFrame(url + " now", 0, 1)).toBe(url);
  for (const text of [
    "[unfinished\nmore prose",
    "{{a b",
    "{{" + "a".repeat(250),
    "[" + "a".repeat(170),
    "[a](" + "b".repeat(2049),
    "`{{chain:base}}` and [brackets] here",
  ])
    expect(replyFrame(text, 0, Infinity)).toBe(text);
});

it.each([
  ["Aave pays **4.1% a", "Aave pays **4.1% a**"],
  ["Aave pays **4.1% ", "Aave pays **4.1%** "],
  ["Aave pays **", "Aave pays "],
  ["Aave pays **4.1%*", "Aave pays **4.1%**"],
  ["Run `aomi ch", "Run `aomi ch`"],
  ["**Base** and *soft", "**Base** and *soft*"],
  ["**Base** pays 2 * 3", "**Base** pays 2 * 3"],
  ["`a ** b` is code", "`a ** b` is code"],
  ["```ts\nconst a = 2 ** 3", "```ts\nconst a = 2 ** 3"],
  ["**One.**\n\n**Two", "**One.**\n\n**Two**"],
])("closes what is open at the end of %j", (frame, shown) => {
  expect(closeFrame(frame)).toBe(shown);
});

it("shows a table line by line, and a line's marker with its words", () => {
  const table = "Rates\n\n| Network | Rate |\n|---|---|\n| Base | 4.6% |\n";
  for (const [end, shown] of [
    ["| Network", "Rates\n\n"],
    ["Rate |\n|--", "Rates\n\n"],
    ["|---|---|\n", "Rates\n\n| Network | Rate |\n|---|---|\n"],
    ["| Base | 4", "Rates\n\n| Network | Rate |\n|---|---|\n"],
    ["4.6% |\n", table],
  ] as const)
    expect(
      replyFrame(table.slice(0, table.indexOf(end) + end.length), 0, Infinity),
    ).toBe(shown);
  for (const mark of ["## ", "- ", "1. ", "> ", "``"])
    expect(replyFrame("One.\n" + mark, 0, Infinity)).toBe("One.\n");
  expect(replyFrame("One.\n## Two", 0, Infinity)).toBe("One.\n## Two");
});

it("keeps flowing through a gap, then finishes at once when the reply ends", () => {
  vi.useFakeTimers();
  const view = renderHook(({ text, live }) => useStreamingReply(text, live), {
    initialProps: { text: "Start ", live: true },
  });
  const text = "Start {{asset:USDC}} " + "more prose ".repeat(10);
  view.rerender({ text, live: true });
  // Nothing new arrives for a second, and it never stands still.
  let before = view.result.current.length;
  for (let i = 0; i < 6; i++) {
    act(() => vi.advanceTimersByTime(160));
    expect(view.result.current).not.toMatch(/\{\{[^}]*$/);
    expect(view.result.current.length).toBeGreaterThan(before);
    before = view.result.current.length;
  }
  expect(before).toBeLessThan(text.length);
  view.rerender({ text, live: false });
  expect(view.result.current.length).toBe(before);
  act(() => vi.advanceTimersByTime(400));
  expect(view.result.current).toBe(text);
  view.rerender({ text: "New turn {{ch", live: true });
  expect(view.result.current).toBe("New turn ");
});

it("holds the words at a reference until its mark is there, but not for long", () => {
  vi.useFakeTimers();
  const ready = vi.fn(() => false);
  const view = renderHook(
    ({ text }) => useStreamingReply(text, true, undefined, ready),
    { initialProps: { text: "On " } },
  );
  view.rerender({ text: "On {{chain:eip155:8453}} now." });
  act(() => vi.advanceTimersByTime(600));
  expect(view.result.current).toBe("On ");
  expect(ready).toHaveBeenCalledWith("chain:eip155:8453");
  act(() => vi.advanceTimersByTime(1500));
  expect(view.result.current).toBe("On {{chain:eip155:8453}} now.");
});

it("carries a reply from the trace to its answer", () => {
  vi.useFakeTimers();
  const shared = { current: "" };
  const text = "The answer goes on from the words the trace had shown.";
  const trace = renderHook(() => useStreamingReply(text, true, shared));
  expect(trace.result.current).toBe("");
  act(() => vi.advanceTimersByTime(300));
  const said = trace.result.current;
  expect(said.length).toBeGreaterThan(0);
  trace.unmount();
  const answer = renderHook(() => useStreamingReply(text, false, shared));
  expect(answer.result.current).toBe(said);
  act(() => vi.advanceTimersByTime(400));
  expect(answer.result.current).toBe(text);
});

it("skips animation for reduced motion while still protecting split markup", () => {
  motion.reduced = true;
  const view = renderHook((text) => useStreamingReply(text, true), {
    initialProps: "On {{chain:",
  });
  expect(view.result.current).toBe("On ");
  view.rerender("On {{chain:base}} see [receipt](https://base");
  expect(view.result.current).toBe("On {{chain:base}} see ");
});
