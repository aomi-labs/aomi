import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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

it("paces appends, catches up, and immediately flushes on stop or replacement", () => {
  vi.useFakeTimers();
  const view = renderHook(({ text, live }) => useStreamingReply(text, live), {
    initialProps: { text: "Start ", live: true },
  });
  const text = "Start {{asset:USDC}} " + "more prose ".repeat(10);
  view.rerender({ text, live: true });
  act(() => vi.advanceTimersToNextFrame());
  expect(view.result.current).toMatch(/^Start \{\{asset:USDC\}\}/);
  expect(view.result.current.length).toBeLessThan(text.length);
  for (let i = 0; i < 32; i++) act(() => vi.advanceTimersToNextFrame());
  expect(view.result.current).toBe(text);
  view.rerender({ text: "New turn {{ch", live: true });
  expect(view.result.current).toBe("New turn ");
  view.rerender({ text: "New turn {{ch", live: false });
  expect(view.result.current).toBe("New turn {{ch");
  act(() => vi.advanceTimersToNextFrame());
  expect(view.result.current).toBe("New turn {{ch");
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
