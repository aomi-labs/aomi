import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LivingMark } from "./living-mark";

let reduced = true;
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  reduced = true;
  frames = [];
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: reduced })),
  );
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    frames.push(frame),
  );
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  Element.prototype.animate ??= vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const part = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll(`[data-part="${name}"]`)].at(-1)!;
/** Plays `ms` of frames and says how far round the ring went. */
function play(root: HTMLElement, ms: number) {
  let far = 0;
  const from = performance.now();
  for (let t = 16; t <= ms && frames.length; t += 16) {
    const [frame] = frames.splice(0);
    act(() => frame!(from + t));
    const turn = part(root, "lap").getAttribute("transform") ?? "";
    far = Math.max(far, Number(/rotate\(([\d.-]+)/.exec(turn)?.[1] ?? 0));
  }
  return far;
}

it("starts as the logo and changes only the small ring", () => {
  const { container, rerender } = render(<LivingMark />);
  const big = part(container, "ring")
    .closest("svg")!
    .querySelector('[data-mark="big"]')!.outerHTML;
  const shapes = new Set([part(container, "ring").getAttribute("d")]);
  for (const state of ["wait", "done", "fail"] as const) {
    rerender(<LivingMark state={state} />);
    shapes.add(part(container, "ring").getAttribute("d"));
    expect(container.querySelector('[data-mark="big"]')!.outerHTML).toBe(big);
  }
  expect(shapes.size).toBe(4);
  rerender(<LivingMark state="ask" />);
  expect(part(container, "ask").getAttribute("transform")).toBe("scale(1.000)");
  rerender(<LivingMark />);
  expect(shapes).toContain(part(container, "ring").getAttribute("d"));
  expect(part(container, "ask").getAttribute("transform")).toBe("scale(0.000)");
});

it("goes round once for each new step, then rests", () => {
  reduced = false;
  const { container, rerender } = render(<LivingMark state="work" step={1} />);
  expect(frames).toHaveLength(0);
  rerender(<LivingMark state="work" step={2} />);
  const far = play(container, 5_000);
  expect(far).toBeGreaterThan(355);
  expect(far).toBeLessThan(385);
  expect(frames).toHaveLength(0);
});

it("draws a finished answer from history without playing it", () => {
  reduced = false;
  const { container } = render(<LivingMark state="done" />);
  expect(frames).toHaveLength(0);
  expect(part(container, "ring").getAttribute("d")).not.toContain("ZM");
});
